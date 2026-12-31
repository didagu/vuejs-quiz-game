import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { unstable_dev } from 'wrangler'

const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(8000)
  let hold = false
  const held: Array<() => void> = []
  await page.routeWebSocket('**/ws/**', client => {
    const server = client.connectToServer()
    server.onMessage(data => {
      if (hold) held.push(() => client.send(data))
      else client.send(data)
    })
  })
  await page.goto(process.env.DEMO_URL || `http://${worker!.address}:${worker!.port}`)
  const id = (name: string) => page.getByTestId(name)
  await id('create').click()
  await id('name').fill('Ada')
  await id('submit').click()
  await id('party').click()
  const dialog = page.getByRole('dialog', { name: 'Party settings' })
  const done = dialog.getByRole('button', { name: 'Done' })
  const death = dialog.getByLabel('Sudden death')
  const tv = dialog.getByLabel(/TV display/)
  const avatar = dialog.getByRole('button', { name: '🐢' })
  await dialog.evaluate(el => {
    new MutationObserver(records => {
      if (records.length) el.setAttribute('data-flashed', 'true')
    }).observe(el, { subtree: true, attributes: true, attributeFilter: ['disabled'] })
  })
  hold = true
  await id('reveal-8').click()
  assert(await done.isEnabled() && await death.isEnabled() && await tv.isEnabled())
  await death.check()
  await id('reveal-0').click()
  await id('reveal-15').click()
  await tv.check()
  await avatar.click()
  async function verify() {
    assert.equal(await id('reveal-15').getAttribute('aria-pressed'), 'true')
    assert.equal(await id('scoring').count(), 0)
    assert.equal(await avatar.getAttribute('aria-pressed'), 'true')
    assert(await death.isChecked() && await tv.isChecked())
    assert.equal(await dialog.getAttribute('data-flashed'), null)
  }
  await verify()
  assert(held.length >= 2, 'expected a delayed ACK and state')
  await done.click()
  hold = false
  held.forEach(send => send())
  await page.locator('[data-testid="custom-live"]:enabled').waitFor()
  await id('party').click()
  await verify()
  await page.reload()
  await id('party').click()
  await verify()
  await page.evaluate(() => window.dispatchEvent(new Event('offline')))
  assert(await done.isDisabled() && await death.isDisabled() && await tv.isDisabled())
  console.log(JSON.stringify({ delayedMessages: held.length, rapidEdits: 6, flash: false, persisted: true, offlineDisabled: true }))
} finally {
  await browser.close()
  await worker?.stop()
}
