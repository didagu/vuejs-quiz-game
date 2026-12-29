import assert from 'node:assert/strict'
import { chromium, webkit, type Page } from 'playwright'
import { openSetupSheet } from './setup-sheets.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'

// Playwright only exposes tap across browsers. Use Chromium's real touch input
// for a pan, including compositor scrolling and pointer cancellation.
async function swipe(page: Page) {
  const session = await page.context().newCDPSession(page)
  for (let y = 500; y >= 300; y -= 20) {
    await session.send('Input.dispatchTouchEvent', {
      type: y === 500 ? 'touchStart' : 'touchMove', touchPoints: [{ x: 170, y }],
    })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

async function verify(page: Page, touchPan: boolean) {
  page.setDefaultTimeout(5000)
  await page.goto(url)
  // Keep a scrollable background even when the home page fits this phone.
  await page.addStyleTag({ content: 'body { padding-bottom: 120vh }' })
  const help = page.getByRole('button', { name: 'How to play' })
  const modal = page.locator('dialog:modal')
  const scroll = () => page.evaluate(() => scrollY)
  await help.focus()
  await page.evaluate(() => scrollTo(0, 12))
  await page.keyboard.press('Enter')
  await modal.waitFor()
  assert.equal(await scroll(), 12)
  assert.ok(await modal.evaluate(d => d.clientHeight === d.scrollHeight))

  async function wheel(x: number, y: number) {
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(200)
  }
  if (touchPan) await swipe(page)
  await wheel(180, 400)
  await wheel(8, 400)
  assert.equal(await scroll(), 12)
  const box = (await modal.boundingBox())!
  await page.touchscreen.tap(box.x + 10, box.y + 90) // dialog padding
  for (const x of [150, 8]) {
    await page.mouse.move(x, 300)
    await page.mouse.down()
    await page.mouse.move(8, 500, { steps: 8 })
    await page.mouse.up()
    assert.equal(await modal.count(), 1, 'drag must not dismiss')
  }
  await page.touchscreen.tap(8, 400)
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await scroll(), 12)
  assert.ok(await help.evaluate(button => document.activeElement === button))

  await page.getByTestId('settings').click()
  // A cancel guard (e.g. saving room settings) must also veto backdrop taps.
  await modal.evaluate(dialog => dialog.addEventListener('cancel', event => event.preventDefault(), { once: true }))
  await page.touchscreen.tap(8, 400)
  assert.equal(await modal.count(), 1)
  await page.touchscreen.tap(8, 400)
  await modal.waitFor({ state: 'hidden' })

  await page.setViewportSize({ width: 390, height: 440 })
  await help.click()
  const shortPageScroll = await scroll()
  await wheel(190, 200)
  assert.ok(await modal.evaluate(d => d.scrollTop > 0))
  await wheel(190, 200)
  assert.equal(await scroll(), shortPageScroll)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  await wheel(190, 200)
  assert.ok(await scroll() > 12, 'page can scroll after Escape')

  await page.getByTestId('custom-solo').click()
  const sheet = await openSetupSheet(page, 'rules')
  await page.touchscreen.tap(180, 8)
  await sheet.waitFor({ state: 'hidden' })
  await openSetupSheet(page, 'rules')
  await page.setViewportSize({ width: 1100, height: 640 })
  await page.locator('dialog.setup:modal').waitFor()
  assert.equal(await modal.count(), 1)
  await page.mouse.click(10, 300)
  await page.getByTestId('quiz-setup').waitFor({ state: 'detached' })
  assert.ok(await page.getByTestId('custom-solo').evaluate(button => document.activeElement === button))
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'visible')
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: process.env.DEMO_CHROME_CHANNEL } : {})
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
    await verify(page, engine === chromium)
    console.log(engine.name(), 'dialog gestures passed')
  } finally {
    await browser.close()
  }
}
