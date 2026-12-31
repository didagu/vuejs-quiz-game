import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'
import { openSetupSheet, closeSetupSheet } from './setup-sheets.ts'

// npm run build && npm run test:host-refresh. Set DEMO_URL for a deployed build.
const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const url = process.env.DEMO_URL || `http://${worker!.address}:${worker!.port}`
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function phone() {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  return page
}

// Let the old socket close, but hold back the new app until the guest has seen
// the disconnect. An ordinary fast reload can replace the socket without a gap.
async function refreshHost(host: Page, guest: Page, whileOffline: () => Promise<void>) {
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  await host.route('**/assets/*.js', async route => {
    await hold
    await route.continue()
  }, { times: 1 })
  await host.reload({ waitUntil: 'commit' })
  try {
    // During play the leaderboard is inside a closed dialog.
    await guest.getByTestId('leaderboard').getByText(/Offline/).waitFor({ state: 'attached' })
    await whileOffline()
  } finally {
    release()
  }
}

try {
  const [host, guest] = await Promise.all([phone(), phone()])
  const click = (id: string) => host.getByTestId(id).click()
  await click('create')
  await host.getByTestId('name').fill('Ada')
  await click('submit')
  const code = await host.getByTestId('room-code').innerText()
  await guest.getByTestId('join').click()
  await guest.getByTestId('code').fill(code)
  await guest.getByTestId('name').fill('Bola')
  await guest.getByTestId('submit').click()
  await guest.getByTestId('room-code').waitFor()

  await click('custom-live')
  await click('edition-geo')
  await click('pack-flags')
  const rules = await openSetupSheet(host, 'rules')
  await rules.getByTestId('count-5').click()
  await closeSetupSheet(rules)
  await click('setup-submit')
  await guest.getByTestId('room-settings').filter({ hasText: /flags/i }).waitFor()

  await refreshHost(host, guest, async () => {
    await guest.getByText('Waiting for the host to reconnect…').waitFor()
    assert.equal(await guest.getByTestId('start').count(), 0)
  })
  assert.equal(await host.getByTestId('room-code').innerText(), code)
  await button(host, 'Manage Bola').waitFor()
  await click('start')
  const flag = host.getByTestId('question-flag')
  const first = await flag.getAttribute('src')
  assert(first)
  const answers = host.getByTestId('answer')
  const votes = answers.locator('.votes')
  await refreshHost(host, guest, async () => {
    await guest.getByTestId('answer').first().click()
    await guest.getByText('Waiting for a player to reconnect…').waitFor()
    assert.equal(await guest.getByTestId('reveal-compact').count(), 0)
  })
  assert.equal(await flag.getAttribute('src'), first)
  await host.getByText('1 / 2 locked in').waitFor()
  assert(await answers.nth(1).isEnabled())
  await answers.nth(1).click()
  await button(host, 'Pause').click()
  await guest.getByText('Paused by host').waitFor()
  assert.deepEqual(await votes.allTextContents(), ['1', '1', '0', '0'])

  // Reload after locking in too. The original selection stays final.
  await button(host, 'Continue').click()
  await host.locator('main[data-phase="question"]').waitFor()
  assert.notEqual(await flag.getAttribute('src'), first)
  await answers.nth(2).click()
  await guest.getByText('1 / 2 locked in').waitFor()
  await host.reload()
  await answers.nth(2).getByLabel('Selected').waitFor()
  assert.equal(await host.locator('[data-testid="answer"]:enabled').count(), 0)
  await guest.getByTestId('answer').last().click()
  await button(host, 'Pause').click()
  await guest.getByText('Paused by host').waitFor()
  assert.deepEqual(await votes.allTextContents(), ['0', '0', '1', '1'])

  await button(host, 'Scores').click()
  await button(host, 'Manage Bola').click()
  await button(host, 'Make host').click()
  await button(guest, 'Continue').waitFor()
  await host.reload()
  await host.getByText('Paused by host').waitFor()
  assert.equal(await button(host, 'Continue').count(), 0)
  await button(guest, 'Continue').click()
  await host.locator('main[data-phase="question"]').waitFor()
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ lobby: true, sameQuestion: true, lockedAnswer: true, handoff: true }))
} finally {
  await browser.close()
  await worker?.stop()
}
