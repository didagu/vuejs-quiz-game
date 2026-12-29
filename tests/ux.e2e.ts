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

async function checkRoomSetup(host: Page) {
  const trigger = host.getByTestId('custom-live')
  const setup = host.getByRole('dialog', { name: 'Room settings', exact: true })
  const modal = host.locator('dialog:modal')
  await trigger.click()
  await setup.waitFor()
  assert.equal(await modal.count(), 1)
  const sheet = (await setup.boundingBox())!
  const { width, height } = host.viewportSize()!
  assert.ok(Math.abs(sheet.x) <= 1 && Math.abs(sheet.width - width) <= 1, 'Room settings fills the phone width')
  assert.ok(Math.abs(sheet.y + sheet.height - height) <= 1, 'Room settings opens at the bottom')

  await setup.getByTestId('setup-rules').click()
  const picker = host.getByRole('dialog', { name: 'Game settings', exact: true })
  await picker.waitFor()
  assert.equal(await modal.count(), 1)
  await host.keyboard.press('Escape')
  await setup.waitFor()
  assert.equal(await modal.count(), 1)
  await host.goBack()
  await setup.waitFor({ state: 'hidden' })
  await host.getByTestId('room-code').waitFor()
  assert.ok(await trigger.evaluate(element => document.activeElement === element))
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

async function assertLaunchToolsDisabled(page: Page) {
  assert(await button(page, 'How to play').isDisabled())
  assert(await page.getByTestId('settings').isDisabled())
}

async function checkDelayedQuickPlay() {
  const page = await open(1280, 640)
  const questions = gate()
  await page.route('**/api/solo*', async route => {
    await questions.promise
    await route.fulfill({ json: [] })
  })
  await page.getByTestId('solo').click()
  await assertLaunchToolsDisabled(page)
  for (const section of ['About', 'Credits', 'Contact']) assert(await button(page, section).isDisabled())
  await button(page, 'Credits').dispatchEvent('click')
  await page.getByRole('heading', { name: 'Pick a mode' }).waitFor()
  questions.release()
  await page.getByTestId('prompt').waitFor()
  await page.close()
}

async function checkDelayedJoin(guest: Page) {
  const holdMessages = await controlRoomMessages(guest)
  const reply = holdMessages()
  const name = guest.getByTestId('name')
  const code = guest.getByTestId('code')
  await guest.getByTestId('join').click()
  await name.fill('Guest')
  await code.fill('000000')
  await guest.getByTestId('submit').click()
  await assertLaunchToolsDisabled(guest)
  for (const field of [name, code]) {
    assert(await field.isEnabled())
    assert(!(await field.isEditable()))
    await field.press('Backspace')
  }
  reply.releaseAck()
  reply.releaseSnapshot()
  await guest.getByRole('alert').filter({ hasText: 'Room not found. Check the code and try again.' }).waitFor()
  assert.equal(await name.inputValue(), 'Guest')
  assert.equal(await code.inputValue(), '000000')
  assert(await name.isEditable())
  assert(await code.isEditable())
  assert(await button(guest, 'How to play').isEnabled())
  const retry = holdMessages()
  retry.releaseAck()
  retry.releaseSnapshot()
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
    assert.equal(await page.getByRole('link', { name: /Open a public GitHub issue/ }).getAttribute('href'),
      'https://github.com/didagu/quizbolt/issues/new')
    assert.equal(await page.getByRole('link', { name: /Report a security issue privately on GitHub/ }).getAttribute('href'),
      'https://github.com/didagu/quizbolt/security/advisories/new')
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
    if (width <= 850) {
      const setup = page.getByRole('dialog', { name: 'Custom solo', exact: true })
      await setup.getByTestId('setup-rules').click()
      await page.getByRole('dialog', { name: 'Game settings', exact: true }).waitFor()
      await page.goBack()
      await page.getByTestId('setup-done').waitFor({ state: 'hidden' })
      await setup.waitFor()
    }
    await page.goBack()
    await page.getByTestId('solo').click()
    await page.getByTestId('prompt').waitFor()
    await checkExit(page)
    await page.close()
  }

  await checkDelayedQuickPlay()
  const host = await open(375, 667)
  const holdCreate = await controlRoomMessages(host)
  const create = holdCreate()
  await host.getByTestId('create').click()
  await host.getByTestId('name').fill('Host')
  await host.getByTestId('submit').click()
  await assertLaunchToolsDisabled(host)
  const help = host.locator('dialog[aria-labelledby="instructions"]')
  await help.evaluate(dialog => (dialog as HTMLDialogElement).showModal())
  create.releaseAck()
  create.releaseSnapshot()
  const code = await host.getByTestId('room-code').innerText()
  await help.waitFor({ state: 'detached' })
  await checkRoomSetup(host)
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
  await checkDelayedJoin(guest)
  await guest.getByTestId('code').fill(code)
  await guest.getByTestId('submit').click()
  await guest.getByTestId('room-code').waitFor()
  await checkFullLobby(host, code)
  await host.getByTestId('start').click()
  await guest.getByTestId('prompt').waitFor()
  for (const socket of extraPlayers) socket.close()
  await guest.reload()
  await button(guest, 'Scores').click()
  const scores = guest.getByRole('dialog', { name: 'Leaderboard' })
  await scores.getByRole('timer').waitFor()
  await scores.getByTestId('leaderboard').and(scores.locator('.sheet-content')).waitFor()
  const sheet = (await scores.boundingBox())!
  const { width, height } = guest.viewportSize()!
  assert.ok(Math.abs(sheet.x) <= 1 && Math.abs(sheet.width - width) <= 1, 'Scores fills the phone width')
  assert.ok(Math.abs(sheet.y + sheet.height - height) <= 1, 'Scores opens at the bottom')
  await guest.getByRole('button', { name: /Back to quiz/ }).click()
  await checkReconnectExit(guest)
  await host.getByTestId('alone').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed launch races, home, information, retry, settings, Back, solo and room exits, reconnect, clipboard, Scores, and the full lobby')
} finally {
  for (const socket of extraPlayers) socket.close()
  await browser.close()
}
