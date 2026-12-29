import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import type { ServerMessage } from '../shared/protocol.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []
async function open(width: number, height: number) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.getByTestId('create').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function checkExit(page: Page) {
  const dialog = page.getByRole('dialog', { name: /Leave this/ })
  await page.goBack()
  await dialog.waitFor()
  assert(await button(page, 'Stay').evaluate(element => document.activeElement === element))
  await button(page, 'Stay').click()
  await page.getByTestId('prompt').waitFor()
  await page.locator('header button').click()
  await dialog.waitFor()
  await button(page, 'Leave').click()
  await page.getByTestId('create').waitFor()
}

function gate() {
  let release!: () => void
  const promise = new Promise<void>(resolve => { release = resolve })
  return { promise, release }
}

async function controlRoomMessages(page: Page) {
  let held: { ack: ReturnType<typeof gate>; snapshot: ReturnType<typeof gate> }
  await page.routeWebSocket('**/ws/**', socket => {
    const { ack, snapshot } = held
    const server = socket.connectToServer()
    server.onMessage(async data => {
      const message = JSON.parse(String(data)) as ServerMessage
      await (message.type === 'ack' ? ack.promise : snapshot.promise)
      socket.send(data)
    })
  })
  return () => {
    held = { ack: gate(), snapshot: gate() }
    return { releaseAck: held.ack.release, releaseSnapshot: held.snapshot.release }
  }
}

async function checkReconnectExit(guest: Page) {
  const seat = () => guest.evaluate(() => sessionStorage.getItem('quizbolt-room'))
  const saved = await seat()
  assert(saved)
  const dialog = guest.getByRole('dialog', { name: 'Leave this room?' })
  const offline = guest.getByTestId('offline')

  const holdMessages = await controlRoomMessages(guest)
  const resume = holdMessages()
  await guest.reload()
  await offline.waitFor()
  await guest.goBack()
  await dialog.waitFor()
  assert(await button(guest, 'Stay').evaluate(element => document.activeElement === element))
  await button(guest, 'Stay').click()
  assert.equal(await seat(), saved)

  resume.releaseAck()
  await button(guest, 'Leave room').click()
  await dialog.waitFor()
  await button(guest, 'Stay').click()
  assert.equal(await seat(), saved)
  resume.releaseSnapshot()
  await offline.waitFor({ state: 'hidden' })
  await guest.getByTestId('prompt').waitFor()

  const leave = holdMessages()
  await guest.reload()
  await offline.waitFor()
  await button(guest, 'Leave room').click()
  await dialog.waitFor()
  await button(guest, 'Leave').click()
  await guest.getByTestId('create').waitFor()
  assert.equal(await seat(), null)
  leave.releaseAck()
  leave.releaseSnapshot()
}

const extraPlayers: WebSocket[] = []
async function checkFullLobby(host: Page, code: string) {
  const address = new URL('/ws/' + code, url)
  address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:'
  for (let number = 3; number <= 12; number++) {
    const socket = new WebSocket(address)
    extraPlayers.push(socket)
    socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'join', name: `Player ${number}` })), { once: true })
  }
  await host.getByText('12/12 online').waitFor()
  const roster = host.getByTestId('leaderboard')
  assert.equal(await roster.getByRole('listitem').count(), 12)
  assert(await host.getByTestId('start').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight))
  const scroll = await roster.evaluate(element => {
    element.scrollTop = element.scrollHeight
    return { panel: element.scrollTop, document: scrollY }
  })
  assert(scroll.panel > 0)
  assert.equal(scroll.document, 0)
  assert(await host.getByTestId('start').evaluate(element => element.getBoundingClientRect().bottom <= innerHeight))
}

try {
  for (const [width, height] of [[360, 640], [375, 667], [1280, 640], [1366, 768]]) {
    const page = await open(width, height)
    const actions = await page.locator('.action').evaluateAll(items => items.map(item => item.getBoundingClientRect().bottom))
    assert.equal(actions.length, 4)
    assert(actions.every(bottom => bottom <= height), JSON.stringify({ width, height, actions }))
    await button(page, 'Contact').click()
    await page.getByText('GitHub issues are public.').waitFor()
    assert.equal(await page.getByRole('link').getAttribute('href'), 'https://github.com/didagu/quizbolt/issues/new')
    await page.goBack()
    await button(page, 'How to play').click()
    await page.getByRole('dialog').getByText('Credits').click()
    await page.getByRole('link', { name: 'CC BY-NC 4.0' }).waitFor()
    await button(page, 'Back').click()
    await page.getByTestId('join').click()
    await page.getByTestId('name').fill('Pat')
    await page.getByTestId('code').fill('!!!000')
    await page.getByTestId('submit').click()
    await page.locator('form [role=alert]').waitFor()
    assert.equal(await page.getByTestId('name').inputValue(), 'Pat')
    await page.goBack()
    await page.getByTestId('custom-solo').click()
    if (width < 850) {
      await page.getByTestId('setup-rules').click()
      await page.goBack()
      await page.getByTestId('setup-done').waitFor({ state: 'hidden' })
      await page.getByTestId('quiz-setup').waitFor()
    }
    await page.goBack()
    await page.getByTestId('solo').click()
    await page.getByTestId('prompt').waitFor()
    await checkExit(page)
    await page.close()
  }

  const host = await open(375, 667)
  await host.getByTestId('create').click()
  await host.getByTestId('name').fill('Host')
  await host.getByTestId('submit').click()
  const code = await host.getByTestId('room-code').innerText()
  await host.evaluate(() => {
    let first = true
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText() {
        if (!first) throw new Error('Denied')
        first = false
      },
    } })
  })
  await button(host, 'Copy').click()
  await host.getByText('Code copied').waitFor()
  await button(host, 'Copy').click()
  await host.getByText(/copy it manually/).waitFor()

  const guest = await open(360, 640)
  await guest.getByTestId('join').click()
  await guest.getByTestId('name').fill('Guest')
  await guest.getByTestId('code').fill(code)
  await guest.getByTestId('submit').click()
  await guest.getByTestId('room-code').waitFor()
  await checkFullLobby(host, code)
  await host.getByTestId('start').click()
  await guest.getByTestId('prompt').waitFor()
  for (const socket of extraPlayers) socket.close()
  await guest.reload()
  await button(guest, 'Scores').click()
  await guest.getByRole('timer').waitFor()
  await guest.getByRole('button', { name: /Back to quiz/ }).click()
  await checkReconnectExit(guest)
  await host.getByTestId('alone').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed home, information, retry, settings, Back, solo and room exits, reconnect, clipboard, Scores, and the full lobby')
} finally {
  for (const socket of extraPlayers) socket.close()
  await browser.close()
}
