import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, devices, type Locator, type Page } from 'playwright'
import type { State } from '../shared/protocol.ts'
import { deck as liveDeck } from '../server/questions.ts'
import { deck } from '../shared/questions.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const questions = [...deck(24), ...liveDeck(12)]
const output = process.env.DEMO_OUTPUT ?? 'evidence'
const desktopViewport = { width: 1440, height: 1000 }
const hostName = 'Maya'
const guestName = 'Theo'

function observeSocket(page: Page) {
  const urls: string[] = []
  const states: State[] = []
  page.on('websocket', (socket) => {
    const address = new URL(socket.url())
    if (!address.pathname.startsWith('/ws/')) return
    urls.push(address.toString())
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return
      const message = JSON.parse(payload)
      if (message.type === 'state') states.push(message.state as State)
    })
  })
  return { urls, states }
}

async function waitFor<T>(read: () => T | undefined, label: string, timeout = 10_000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const result = read()
    if (result !== undefined) return result
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timed out waiting for ${label}`)
}

async function question(page: Page, expected?: string) {
  if (expected) {
    await page.getByTestId('prompt').filter({ hasText: expected }).waitFor()
  }
  const text = (await page.getByTestId('prompt').innerText()).trim()
  const card = questions.find(({ prompt }) => prompt === text)

  await page.getByTestId('answer').nth(3).waitFor()
  const options = await page.getByTestId('answer').locator('span').allTextContents()
  const correct = card ? options.indexOf(card.options[card.correct]) : undefined
  if (card) assert.notEqual(correct, -1)
  else assert.equal(new Set(options).size, 4)
  return { prompt: text, correct }
}

async function allDisabled(buttons: Locator) {
  for (const button of await buttons.all()) assert.equal(await button.isDisabled(), true)
}

async function enableNetworkDrop(page: Page) {
  await page.addInitScript(() => {
    const sockets = new Set<WebSocket>()
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(target, args): WebSocket {
        const socket: WebSocket = Reflect.construct(target, args)
        if (new URL(socket.url).pathname.startsWith('/ws/')) sockets.add(socket)
        socket.addEventListener('close', () => sockets.delete(socket), { once: true })
        return socket
      },
    })
    window.addEventListener('demo-network-drop', () => {
      for (const socket of sockets) socket.close()
    })
  })
}

async function dropNetwork(page: Page) {
  await page.context().setOffline(true)
  // Chromium's offline emulation can leave existing WebSockets open.
  await page.evaluate(() => window.dispatchEvent(new Event('demo-network-drop')))
  await page.getByTestId('offline').waitFor({ timeout: 5_000 })
}

const browser = await chromium.launch(
  process.env.DEMO_CHROME_CHANNEL ? { channel: process.env.DEMO_CHROME_CHANNEL } : {},
)
try {
  await mkdir(output, { recursive: true })
  const desktop = await browser.newContext({ viewport: desktopViewport, reducedMotion: 'reduce' })
  const mobile = await browser.newContext({ ...devices['Pixel 7'], reducedMotion: 'reduce' })
  const host = await desktop.newPage()
  const guest = await mobile.newPage()
  const hostSocket = observeSocket(host)
  const guestSocket = observeSocket(guest)
  await Promise.all([enableNetworkDrop(host), enableNetworkDrop(guest)])
  await Promise.all([host.goto(url), guest.goto(url)])
  await host.getByTestId('create').waitFor()
  await host.screenshot({ path: `${output}/home.png`, fullPage: true })

  await host.getByTestId('create').click()
  await host.getByTestId('name').fill(hostName)
  await host.getByTestId('submit').click()
  const code = (await host.getByTestId('room-code').innerText()).trim()
  assert.match(code, /^[A-Z0-9]{4,8}$/)

  await host.getByTestId('custom-live').click()
  const topic = host.getByTestId('topic-animal:dinosaurs')
  await topic.focus()
  await host.keyboard.press('Enter')
  assert.equal(await topic.getAttribute('aria-pressed'), 'true')
  assert.ok(await topic.evaluate(button => button === document.activeElement))
  await host.keyboard.press('Enter')
  assert.equal(await topic.getAttribute('aria-pressed'), 'false')
  assert.ok(await host.getByTestId('topic-search').evaluate(input => input === document.activeElement))

  const unsavedCount = host.getByTestId('count-10')
  await unsavedCount.click()
  const hostStateOffset = hostSocket.states.length
  await dropNetwork(host)
  await desktop.setOffline(false)
  await waitFor(() => hostSocket.states.slice(hostStateOffset).find(state => state.host === state.me), 'host lobby recovery')
  await host.getByTestId('offline').waitFor({ state: 'hidden' })
  assert.equal(await unsavedCount.getAttribute('aria-pressed'), 'true')
  await host.getByTestId('setup-cancel').click()
  assert.match(await host.getByTestId('room-settings').innerText(), /^Global · 5 questions/)

  await guest.getByTestId('join').click()
  await guest.getByTestId('name').fill(guestName)
  await guest.getByTestId('code').fill(code)
  await guest.getByTestId('submit').click()
  await host.getByTestId('leaderboard').getByText(guestName, { exact: false }).first().waitFor()
  await host.getByTestId('start').click()

  let hostScore = 0
  let guestScore = 0
  let liveApi = 0
  for (let round = 1; round <= 5; round++) {
    const [hostState, guestState] = await Promise.all([
      waitFor(() => hostSocket.states.find((state) => state.phase === 'question' && state.round === round), `host round ${round}`),
      waitFor(() => guestSocket.states.find((state) => state.phase === 'question' && state.round === round), `guest round ${round}`),
    ])
    assert.equal(hostState.roundId, guestState.roundId)
    assert.equal(hostState.deadline, guestState.deadline)
    assert.equal(hostState.question?.prompt, guestState.question?.prompt)
    const [hostCard, guestCard] = await Promise.all([question(host, hostState.question?.prompt), question(guest, guestState.question?.prompt)])
    assert.equal(hostCard.prompt, guestCard.prompt)
    assert.equal(hostCard.prompt, hostState.question?.prompt)
    if (round === 2) {
      const scores = guest.getByRole('button', { name: 'Scores', exact: true })
      await scores.click()
      const standings = guest.getByRole('dialog', { name: 'Leaderboard' })
      await standings.getByText(hostName, { exact: false }).first().waitFor()
      await standings.getByRole('button', { name: 'Back to quiz' }).click()
      await standings.waitFor({ state: 'hidden' })
      await Promise.all([
        host.screenshot({ path: `${output}/match.png`, fullPage: true }),
        guest.screenshot({ path: `${output}/mobile.png`, fullPage: true }),
      ])
    }

    if (round === 1) {
      const guestConnections = guestSocket.urls.length
      await dropNetwork(guest)
      await waitFor(() => hostSocket.states.find((state) => state.players.some((player) => player.name === guestName && !player.online)), 'guest marked offline', 5_000)
      await host.getByTestId('alone').waitFor({ timeout: 5_000 })
      await host.screenshot({ path: `${output}/alone.png` })
      const resumeOffset = guestSocket.states.length
      await mobile.setOffline(false)
      await waitFor(() => guestSocket.states.slice(resumeOffset).find((state) => state.roundId === guestState.roundId && state.players.some((player) => player.name === guestName && player.online)), 'guest socket recovery', 7_000)
      assert.ok(guestSocket.urls.length > guestConnections)
      const reloadOffset = guestSocket.states.length
      await guest.reload()
      const restored = await waitFor(() => guestSocket.states.slice(reloadOffset).find((state) => state.roundId === guestState.roundId && state.phase === 'question'), 'guest session restored after reload', 5_000)
      assert.equal(restored.me, guestState.me)
      assert.equal(restored.deadline, guestState.deadline)
      assert.equal(restored.players.length, 2)
      await host.getByTestId('alone').waitFor({ state: 'hidden' })
    }

    // Provider answers remain private until the server reveals them.
    if (hostState.question?.source === 'trivia') liveApi++
    assert.equal(hostState.correct, undefined)
    const hostChoice = hostCard.correct ?? 0
    const guestChoice = (hostChoice + 1) % 4
    await host.getByTestId('answer').nth(hostChoice).click()
    await waitFor(() => hostSocket.states.find((state) => state.round === round && state.choice === hostChoice), 'accepted host answer')
    await allDisabled(host.getByTestId('answer'))
    await guest.getByTestId('answer').nth(guestChoice).click()
    const [hostReveal, guestReveal] = await Promise.all([
      waitFor(() => hostSocket.states.find((state) => state.phase === 'reveal' && state.round === round), `host reveal ${round}`),
      waitFor(() => guestSocket.states.find((state) => state.phase === 'reveal' && state.round === round), `guest reveal ${round}`),
    ])
    await Promise.all([host, guest].map(async page => {
      const countdown = page.getByTestId('reveal-compact')
      await countdown.waitFor()
      assert.match((await countdown.innerText()).trim(), round === 5 ? /^Results\s*\d+s$/ : /^Next\s*\d+s$/)
      assert.equal(await page.getByTestId('countdown').count(), 0)
      const bar = page.locator('.track.revealing > div')
      const width = await bar.evaluate(el => el.getBoundingClientRect().width)
      assert.ok(width > 0)
      await page.waitForFunction(initial => {
        const fill = document.querySelector('.track.revealing > div')
        return fill && fill.getBoundingClientRect().width < initial
      }, width, { timeout: 2000 })
    }))
    if (round === 3) {
      await host.screenshot({ path: `${output}/compact.png` })
    }
    assert.deepEqual(hostReveal.players, guestReveal.players)
    assert.equal(hostReveal.correct, guestReveal.correct)
    assert.ok(hostReveal.correct !== undefined)
    if (hostCard.correct !== undefined) assert.equal(hostReveal.correct, hostCard.correct)
    if (hostReveal.correct === hostChoice) hostScore += 100
    if (hostReveal.correct === guestChoice) guestScore += 100
    assert.ok(hostReveal.players.some((player) => player.name === hostName && player.score === hostScore))
    assert.ok(hostReveal.players.some((player) => player.name === guestName && player.score === guestScore))
  }

  await Promise.all([host.getByTestId('finished').waitFor(), guest.getByTestId('finished').waitFor()])
  const finalState = hostSocket.states.at(-1)
  assert.equal(finalState?.phase, 'finished')
  const result = finalState.players.find((player) => player.name === hostName)
  assert.ok(result)
  const score = (await host.getByTestId('score').innerText()).trim()
  assert.equal(Number(score), result.score)
  for (const page of [host, guest]) {
    const row = page.getByTestId('leaderboard').locator('li').filter({ hasText: hostName })
    assert.match(await row.innerText(), new RegExp(`\\b${result.score}\\b`))
  }
  for (const { urls } of [hostSocket, guestSocket]) {
    assert.ok(urls.length > 0)
    assert.ok(urls.every((address) => {
      const endpoint = new URL(address)
      return ['ws:', 'wss:'].includes(endpoint.protocol) && /^\/ws\/(new|[A-Z0-9]{6})$/.test(endpoint.pathname)
    }))
  }

  // Opening the room in a second tab copies its session and moves the host seat.
  await host.getByTestId('custom-live').click()
  const newTab = desktop.waitForEvent('page')
  await host.evaluate(() => { window.open(location.href, '_blank') })
  const replacement = await newTab
  await replacement.getByTestId('custom-live').waitFor()
  await host.getByText('Your seat moved to another tab.').waitFor()
  assert.equal(await host.getByTestId('quiz-setup').count(), 0)
  await replacement.close()

  const solo = await browser.newPage({ reducedMotion: 'reduce' })
  const soloSocket = observeSocket(solo)
  await solo.goto(url)
  await solo.getByTestId('solo').focus()
  await solo.keyboard.press('Enter')
  let soloScore = 0
  let soloApi = 0
  const seen = new Set<string>()
  for (let round = 1; round <= 10; round++) {
    const card = await question(solo)
    assert.ok(!seen.has(card.prompt), 'Solo repeated a question')
    seen.add(card.prompt)
    if (card.correct === undefined) soloApi++
    const choice = card.correct === undefined ? 0 : round <= 8 ? card.correct : (card.correct + 1) % 4
    const target = solo.getByTestId('answer').nth(choice)
    await target.focus()
    await solo.keyboard.press('Space')
    await allDisabled(solo.getByTestId('answer'))
    const right = await target.evaluate(button => button.classList.contains('mint'))
    if (card.correct !== undefined) assert.equal(right, choice === card.correct)
    if (right) soloScore += 100
    await solo.keyboard.press('Tab')
    const more = solo.getByRole('button', { name: 'Show full explanation' })
    if (await more.isVisible()) {
      assert.ok(await more.evaluate(button => button === document.activeElement))
      await solo.keyboard.press('Enter')
      const details = solo.getByRole('dialog', { name: 'Answer explanation' })
      await details.waitFor()
      await solo.keyboard.press('Escape')
      await details.waitFor({ state: 'hidden' })
      assert.ok(await more.evaluate(button => button === document.activeElement))
      await solo.keyboard.press('Tab')
    }
    assert.ok(await solo.getByTestId('next').evaluate(button => button === document.activeElement))
    await solo.keyboard.press('Enter')
  }
  await solo.getByTestId('finished').waitFor()
  assert.equal((await solo.getByTestId('score').innerText()).trim(), String(soloScore))
  await solo.getByTestId('restart').click()
  await question(solo)
  assert.equal((await solo.getByTestId('score').innerText()).trim(), '0')

  assert.equal(soloSocket.urls.length, 0, 'Solo should never open a room socket')
  const timedSolo = await browser.newPage({ reducedMotion: 'reduce' })
  await timedSolo.goto(url)
  await timedSolo.getByTestId('settings').click()
  await timedSolo.getByTestId('solo-timer').check()
  await timedSolo.getByRole('button', { name: 'Done', exact: true }).click()
  await timedSolo.reload()
  await timedSolo.getByTestId('solo').click()
  const firstTimedCard = await question(timedSolo)
  const countdown = timedSolo.getByTestId('countdown')
  const firstSeconds = Number.parseInt(await countdown.innerText(), 10)
  assert.ok(firstSeconds > 0)
  await timedSolo.getByText('Time’s up!', { exact: true }).waitFor({ timeout: (firstSeconds + 5) * 1000 })
  assert.equal(await countdown.count(), 0)
  assert.equal((await timedSolo.getByTestId('score').innerText()).trim(), '0')
  await allDisabled(timedSolo.getByTestId('answer'))
  await timedSolo.getByTestId('next').click()
  assert.notEqual((await question(timedSolo)).prompt, firstTimedCard.prompt)
  assert.ok(Number.parseInt(await countdown.innerText(), 10) >= firstSeconds - 1)

  console.log(JSON.stringify({
    transport: 'websocket',
    multiplayer: { rounds: 5, hostScore: result.score, guestScore, liveApi, offlineRecovery: true, reloadRecovery: true },
    solo: { rounds: 10, score: soloScore, soloApi, restart: true, timedExpiry: true, timedReset: true },
    screenshots: ['home.png', 'match.png', 'mobile.png', 'compact.png', 'alone.png'].map((file) => `${output}/${file}`),
  }, null, 2))
} finally {
  await browser.close()
}
