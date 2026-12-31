import assert from 'node:assert/strict'
import { chromium, type WebSocketRoute } from 'playwright'
import type { Command, State } from '../shared/protocol.ts'

const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 667 } })
  page.setDefaultTimeout(5000)
  await page.clock.install()
  const session = { code: 'ABCDEF', token: 'saved-seat' }
  const state: State = {
    code: session.code, host: 'host', me: 'host',
    players: ['host', 'guest'].map(id => ({ id, name: id, online: true, answered: false, score: 0 })),
    phase: 'question', round: 1, total: 5, roundId: 'one', choice: null,
    question: { flag: 'de', prompt: 'Which country?', category: 'World flags',
      options: ['Germany', 'France', 'Spain', 'Italy'] },
    now: 1000, deadline: 16000, duration: 15000,
  }
  await page.addInitScript(seat => sessionStorage.setItem('quizbolt-room', JSON.stringify(seat)), session)
  if (!process.env.DEMO_URL) {
    await page.route('http://quiz.test/**', route => {
      const path = new URL(route.request().url()).pathname
      return route.fulfill({ path: 'dist' + (path === '/' ? '/index.html' : path) })
    })
  }

  let connection!: WebSocketRoute
  let resumes = 0
  let confirmMissingSnapshot!: () => void
  const missed = new Promise<void>(resolve => { confirmMissingSnapshot = resolve })
  const answers: number[] = []
  function publish() { connection.send(JSON.stringify({ type: 'state', state })) }
  // Even with DEMO_URL, every socket terminates in this test.
  await page.routeWebSocket(/.*/, socket => {
    connection = socket
    socket.onMessage(data => {
      const command: Command = JSON.parse(String(data))
      if (command.type === 'resume') {
        assert.equal(command.token, session.token)
        resumes++
        socket.send(JSON.stringify({ type: 'ack', session }))
        if (resumes === 5) confirmMissingSnapshot() // Acknowledged without a snapshot.
        else publish()
      } else if (command.type === 'answer') {
        answers.push(command.choice)
        // Drop the first answer entirely. Accept the second, but lose its snapshot.
        if (answers.length === 1) return
        state.choice = command.choice
        state.players[0].answered = true
        socket.send(JSON.stringify({ type: 'ack' }))
        if (answers.length > 2) publish()
      }
    })
  })

  await page.goto(process.env.DEMO_URL || 'http://quiz.test/')
  const buttons = page.getByTestId('answer')
  const enabled = page.locator('[data-testid="answer"]:enabled')
  await enabled.first().waitFor()
  await buttons.nth(1).click()
  assert(await buttons.first().isDisabled())
  await page.getByText('Syncing with the room…').waitFor()
  await page.clock.fastForward(3500)
  await enabled.first().waitFor()
  assert.equal(resumes, 2)
  assert.deepEqual(answers, [1], 'a dropped answer must not be replayed')

  await buttons.first().click()
  await page.clock.fastForward(500)
  assert(await buttons.first().isDisabled(), 'wait for the confirmed choice even after an ack')
  await page.clock.fastForward(3000)
  await page.getByText(/Answer locked/).waitFor()
  assert.equal(resumes, 3)
  assert.deepEqual(answers, [1, 0])
  assert.equal(await enabled.count(), 0)

  // The clock expires without a reveal. Even a repeated stale snapshot should
  // produce only one recovery attempt for that deadline.
  state.now = state.deadline
  await page.clock.fastForward(18000)
  await page.getByTestId('countdown').filter({ hasText: /^0s$/ }).waitFor()
  await page.clock.fastForward(4000)
  assert.equal(resumes, 4)
  Object.assign(state, { phase: 'reveal', paused: true, deadline: 0, correct: 0 })
  publish()
  await page.getByTestId('reveal-compact').filter({ hasText: 'Paused' }).waitFor()
  await page.clock.fastForward(20000)
  assert.equal(resumes, 4)
  assert.deepEqual(answers, [1, 0])
  Object.assign(state, { phase: 'question', round: 2, roundId: 'two', paused: false, deadline: 31000, choice: null })
  state.players[0].answered = false
  publish()
  await enabled.first().waitFor()
  await buttons.nth(2).click()
  await page.getByText(/Answer locked/).waitFor()
  await page.clock.fastForward(3500)
  assert.equal(resumes, 4, 'a healthy answer must not cause a reconnect')
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  await page.getByTestId('offline').waitFor()
  await page.clock.fastForward(20000)
  assert.equal(resumes, 4, 'wait for the browser to return online')
  assert.deepEqual(answers, [1, 0, 2])
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await Promise.race([missed, page.waitForTimeout(3000)])
  assert.equal(resumes, 5)
  await page.clock.fastForward(4500)
  await page.clock.fastForward(500)
  await page.getByTestId('offline').waitFor({ state: 'hidden' })
  assert.equal(resumes, 6, 'a missing resume snapshot should trigger another attempt')
  assert.deepEqual(answers, [1, 0, 2])
  console.log(JSON.stringify({ resumes, answers, paused: true, repeatedDeadline: true, offline: true }))
} finally {
  await browser.close()
}
