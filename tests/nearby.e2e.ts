import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'
import { world } from '../server/world.ts'
import { extraFlags } from '../server/extra-flags.ts'
import { openSetupSheet, closeSetupSheet } from './setup-sheets.ts'
import type { ServerMessage } from '../shared/protocol.ts'

// npm run build && npm run test:nearby. Set DEMO_URL to exercise a deployed build.
const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const url = process.env.DEMO_URL || `http://${worker!.address}:${worker!.port}`
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []

const countries = new Map<string, string>([...world, ...extraFlags].map(([code, country]) => [code, country.replace(/^the /i, '')]))
const here = { latitude: 0.01, longitude: -33.41, accuracy: 10 }
const evidence = 'evidence/nearby'
async function phone(geolocation = here, denied = false) {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', geolocation, permissions: denied ? [] : ['geolocation'],
  })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const message = JSON.parse(payload.toString()) as ServerMessage
    if (message.type === 'state' && message.state.phase === 'reveal') errors.push('Unexpected answer reveal')
  }))
  await page.goto(url)
  return page
}
async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflow')
  await page.screenshot({ path: evidence + '/' + name + '.png', fullPage: true })
}
async function search(page: Page, expected: RegExp) {
  await page.getByTestId('join').click()
  await page.getByTestId('nearby-find').click()
  await page.getByTestId('nearby-status').filter({ hasText: expected }).waitFor()
  assert.equal(await page.getByTestId('nearby-room').count(), 0)
  assert(await page.getByTestId('code').isEditable())
  await page.context().close()
}
try {
  await mkdir(evidence, { recursive: true })
  const host = await phone()
  const click = (id: string) => host.getByTestId(id).click()
  await click('create')
  await host.getByTestId('name').fill('Ada')
  await click('submit')
  const code = await host.getByTestId('room-code').innerText()
  const listing = host.getByTestId('nearby-host')
  assert.equal(await listing.isChecked(), false)
  const empty = /no .*room|nothing|none found/i
  await search(await phone(), empty)
  await listing.click()
  await host.locator('[data-testid="nearby-host"]:checked:enabled').waitFor()
  await capture(host, 'listed')
  await search(await phone(here, true), /denied|permission|allow|blocked|location access/i)
  await search(await phone({ ...here, latitude: 1 }), empty)
  const guest = await phone({ ...here, latitude: here.latitude + 0.0001 })
  await guest.getByTestId('join').click()
  await guest.getByTestId('nearby-find').click()
  const result = guest.getByTestId('nearby-room').filter({ hasText: code })
  await result.waitFor()
  await capture(guest, 'found')
  await result.click()
  assert.equal(await guest.getByTestId('code').inputValue(), code)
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
  await host.getByTestId('room-settings').filter({ hasText: /flags/i }).waitFor()
  await click('party')
  assert.equal(await host.getByTestId('scoring').count(), 0)
  await click('reveal-0')
  await host.locator('[data-testid="reveal-0"][aria-pressed=true]').waitFor()
  await capture(host, 'rules')
  await host.getByRole('button', { name: 'Done', exact: true }).click()
  await click('start')
  await host.getByTestId('question-flag').waitFor()
  await search(await phone(), empty)
  const seen = new Set<string>()
  for (let round = 1; round <= 5; round++) {
    const flag = host.getByTestId('question-flag')
    const src = await flag.getAttribute('src')
    assert(src && !seen.has(src))
    seen.add(src)
    const country = countries.get(src.split('/').pop()!.replace('.svg', ''))
    assert(country, src)
    const next = await flag.elementHandle()
    assert(next)
    const answer = (page: Page) => page.getByTestId('answer').filter({ has: page.getByText(country, { exact: true }) }).click()
    await answer(host)
    // Separate the correct answers enough to survive integer bonus rounding.
    await guest.waitForTimeout(650)
    await answer(guest)
    await next.waitForElementState('hidden', { timeout: 2500 })
  }
  for (const page of [host, guest]) await page.getByTestId('finished').waitFor()
  const points = (page: Page) => page.getByTestId('score').innerText().then(Number)
  const fast = await points(host), slow = await points(guest)
  assert(fast > slow && slow >= 500 && fast <= 1000, JSON.stringify({ fast, slow }))
  await capture(host, 'finished')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ rounds: seen.size, fast, slow, evidence }))
} finally {
  await browser.close()
  await worker?.stop()
}
