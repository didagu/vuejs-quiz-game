import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { unstable_dev } from 'wrangler'

const worker = await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(5000)
  await page.goto('http://' + worker.address + ':' + worker.port)
  const byId = (id: string) => page.getByTestId(id)
  const click = (id: string) => byId(id).click()
  await click('custom-solo')
  await click('edition-ng')
  await click('setup-packs')
  await click('pack-diaspora')
  await click('setup-done')
  await page.locator('details summary').filter({ hasText: 'Saved presets' }).click()
  await click('preset-save')
  await page.reload()
  await click('custom-solo')
  await page.locator('details summary').filter({ hasText: 'Saved presets' }).click()
  await click('preset-load')
  await byId('availability').filter({ hasText: /\d+ fresh/ }).waitFor()
  const initial = parseInt(await byId('availability').innerText())
  assert.ok(initial >= 30)
  await click('setup-submit')
  const seen = new Set<string>()
  for (let game = 0; game < 3; game++) {
    if (game === 1) {
      await page.reload()
      await click('custom-solo')
      await byId('availability').filter({ hasText: (initial - 10) + ' fresh' }).waitFor()
      await click('setup-submit')
    } else if (game === 2) await click('restart')
    for (let i = 0; i < 10; i++) {
      const prompt = await byId('prompt').innerText()
      assert.ok(!seen.has(prompt), prompt)
      seen.add(prompt)
      await byId('answer').first().click()
      await click('next')
    }
    await byId('finished').waitFor()
  }
  console.log(JSON.stringify({ savedPreset: true, initial, unique: seen.size, games: 3 }))
} finally {
  await browser.close()
  await worker.stop()
}
