import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'

// The real Worker keeps both the room history and the shorter-game offer.
// Speed up only the reveal, keeping a full game below the per-socket rate limit.
const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error',
  vars: { TRIVIA_URL: 'off', REVEAL_MS: '380' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const url = process.env.DEMO_URL ?? `http://${worker!.address}:${worker!.port}`
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []
const output = 'evidence/deck-flow'
const tap = (page: Page, id: string) => page.getByTestId(id).tap()
const availability = (page: Page, text: string) => page.getByTestId('availability').filter({ hasText: text }).waitFor()
async function phone(width: number, height: number) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(worker ? 8000 : 18000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  return page
}
async function layout(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${output}/${name}.png` })
  const issues = await page.getByTestId('quiz-setup').evaluate(dialog => {
    const targets = dialog.querySelectorAll<HTMLElement>('.setup-footer button, .setup-footer label, .editions button')
    const invalid = [...targets].filter(target => {
      const rect = target.getBoundingClientRect()
      if (rect.width === 0) return false
      return rect.left < 0 || rect.right > innerWidth || target.scrollWidth > target.clientWidth + 1 ||
        !!target.closest('.setup-footer') && (rect.bottom > innerHeight || rect.top < 0)
    })
    return invalid.map(t => t.innerText)
  })
  assert.deepEqual(issues, [], name)
}

try {
  await mkdir(output, { recursive: true })
  const host = await phone(360, 640)
  const peer = await phone(390, 844)
  await tap(host, 'create')
  await host.getByTestId('name').fill('Host')
  await tap(host, 'submit')
  const code = await host.getByTestId('room-code').innerText()
  await peer.goto(url + '/?room=' + code)
  await peer.getByTestId('name').fill('Guest')
  await tap(peer, 'submit')
  await tap(host, 'custom-live')
  await tap(host, 'check-availability')
  await availability(host, worker ? '12 fresh · 12 in this batch' : 'in this batch')
  await layout(host, 'live-global')
  for (const id of ['edition-ng', 'setup-packs', 'pack-diaspora', 'setup-done', 'setup-rules', 'count-20', 'setup-done', 'fresh-only']) {
    await tap(host, id)
  }
  await availability(host, '43 fresh · 43 total')
  await layout(host, 'live-japa')
  await tap(host, 'setup-submit')
  await peer.getByTestId('room-settings').filter({ hasText: /20 questions.*Fresh only.*Japa/ }).waitFor()

  const prompts = new Set<string>()
  async function play(count: number) {
    await tap(host, 'start')
    for (let round = 1; round <= count; round++) {
      const state = host.locator('main[data-phase=question]')
      await state.locator('.meta').getByText(`${round} / ${count}`, { exact: true }).waitFor()
      const prompt = await state.getByTestId('prompt').innerText()
      assert(!prompts.has(prompt), prompt)
      prompts.add(prompt)
      await Promise.all([host, peer].map(page => page.getByTestId('answer').first().tap()))
    }
    await host.getByTestId('finished').waitFor()
  }
  await play(20)
  await tap(host, 'custom-live')
  await availability(host, '23 fresh · 43 total')
  await tap(host, 'setup-cancel')
  await play(20)
  await peer.reload()
  await peer.getByTestId('finished').waitFor()
  await tap(host, 'custom-live')
  await availability(host, '3 fresh · 43 total · Shorter game')
  await layout(host, 'live-three-left')
  await tap(host, 'setup-cancel')
  await tap(host, 'start')
  await peer.getByText(/Only 3 of 20/).waitFor()
  await host.getByTestId('start').filter({ hasText: 'Play 3 questions' }).waitFor()
  await play(3)
  assert.equal(prompts.size, 43)
  await tap(host, 'start')
  await host.getByRole('alert').filter({ hasText: 'No fresh questions left' }).waitFor()
  await tap(host, 'custom-live')
  await availability(host, '0 fresh · 43 total · Allow repeats')
  assert(await host.getByTestId('setup-submit').isDisabled())
  await layout(host, 'live-exhausted')
  await tap(host, 'fresh-only')
  await availability(host, 'Includes repeats')
  await tap(host, 'setup-submit')
  await peer.getByTestId('room-settings').filter({ hasNotText: 'Fresh only' }).waitFor()
  await tap(host, 'start')
  await host.locator('main[data-phase=question]').waitFor()
  assert(prompts.has(await host.getByTestId('prompt').innerText()))
  console.log('Japa 20 + 20 + 3 unique, then repeats enabled')

  // The live provider changes between requests. Only the local fixture has a fixed Global pool.
  if (!worker) {
    assert.deepEqual(errors, [])
    console.log('Hosted room exhaustion and replay recovery passed')
  } else {
    const solo = await phone(320, 568)
    for (const expected of [24, 14, 4]) {
      await tap(solo, 'custom-solo')
      await tap(solo, 'check-availability')
      await availability(solo, expected + ' fresh · 24 in this batch')
      await layout(solo, 'solo-global-' + expected)
      await tap(solo, 'setup-submit')
      await solo.getByTestId('prompt').waitFor()
      await solo.reload()
    }
    await tap(solo, 'custom-solo')
    await tap(solo, 'check-availability')
    await availability(solo, '0 fresh · 24 in this batch')
    await tap(solo, 'fresh-only')
    await availability(solo, 'Allow repeats')
    await tap(solo, 'fresh-only')
    await availability(solo, 'Includes repeats')
    await tap(solo, 'edition-geo')
    await availability(solo, 'total countries')
    await layout(solo, 'solo-world')
    await tap(solo, 'setup-submit')
    await solo.getByTestId('prompt').waitFor()
    await solo.reload()
    await tap(solo, 'custom-solo')
    await availability(solo, 'total countries')
    assert.equal(await solo.getByTestId('pack-world').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(errors, [])
    console.log('Global preview, solo history after reload, world settings and mobile touch passed')
  }
} catch (error) {
  for (const context of browser.contexts()) console.error((await context.pages()[0].locator('body').innerText()).slice(0, 400))
  throw error
} finally {
  await browser.close()
  await worker?.stop()
}
