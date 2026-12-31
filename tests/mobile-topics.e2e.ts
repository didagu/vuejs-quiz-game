import assert from 'node:assert/strict'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import { openSetupSheet } from './setup-sheets.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const viewport = { width: 390, height: 844 }

// A phone keyboard shrinks the visual viewport without resizing the layout.
// The browser can also pan the visible area while keeping its height unchanged.
async function keyboard(page: Page, height: number, offsetTop = 0) {
  await page.evaluate(async ({ height, offsetTop }) => {
    const visible = window.visualViewport!
    const resize = visible.height !== height
    const pan = visible.offsetTop !== offsetTop
    Object.defineProperties(visible, {
      height: { configurable: true, value: height },
      offsetTop: { configurable: true, value: offsetTop },
    })
    if (resize) visible.dispatchEvent(new Event('resize'))
    if (pan) visible.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }, { height, offsetTop })
}

async function assertReachable(control: Locator) {
  const bounds = await control.evaluate(element => {
    const { top, bottom, left, width, height } = element.getBoundingClientRect()
    const visible = window.visualViewport!
    return {
      top, bottom, from: visible.offsetTop, to: visible.offsetTop + visible.height,
      hittable: [top + 1, top + height / 2, bottom - 1].every(y =>
        element.contains(document.elementFromPoint(left + width / 2, y))),
    }
  })
  assert.ok(bounds.hittable && bounds.top >= bounds.from && bounds.bottom <= bounds.to,
    control + ' must be fully above the keyboard and tappable ' + JSON.stringify(bounds))
}

async function verify(page: Page) {
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.getByTestId('custom-solo').tap()
  const sheet = await openSetupSheet(page, 'topics')
  const search = sheet.getByTestId('topic-search')
  const done = sheet.getByTestId('setup-done')
  const dinosaurs = sheet.getByTestId('topic-animal:dinosaurs')
  const pop = sheet.getByTestId('topic-music:pop')
  await dinosaurs.tap()
  await search.tap()
  await keyboard(page, 500)
  await assertReachable(search)
  await assertReachable(pop)
  await assertReachable(done)

  await keyboard(page, viewport.height)
  await pop.tap()
  await dinosaurs.tap()
  assert.ok(await search.evaluate(element => element === document.activeElement))
  await keyboard(page, 410)
  await keyboard(page, 410, 344)
  await page.keyboard.type('n')
  assert.equal(await search.inputValue(), 'n')
  await assertReachable(search)
  await assertReachable(sheet.locator('.results button').first())
  await assertReachable(done)

  const more = sheet.getByTestId('topics-more')
  async function verifyLastResult() {
    await sheet.locator('.sheet-content').evaluate(content => { content.scrollTop = content.scrollHeight })
    await assertReachable(more)
    await assertReachable(search)
    await assertReachable(done)
  }
  await verifyLastResult()
  assert.ok(await search.evaluate(element =>
    element.matches(':focus-visible') && parseFloat(getComputedStyle(element).outlineWidth) > 0))
  for (const control of [search, more, done]) {
    assert.equal(await control.evaluate(element =>
      getComputedStyle(element).getPropertyValue('-webkit-tap-highlight-color')), 'rgba(0, 0, 0, 0)')
  }
  // A short screen must fit the full last button, even when scrolled to the limit.
  await page.setViewportSize({ width: 320, height: 568 })
  await keyboard(page, 284)
  await verifyLastResult()
  await done.tap()
  await keyboard(page, 568)
  assert.match(await page.getByTestId('setup-topics').innerText(), /Pop music/)
}

const channel = process.env.DEMO_CHROME_CHANNEL
for (const engine of channel ? [chromium] : [chromium, webkit]) {
  const browser = await engine.launch({ channel })
  try {
    const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    await verify(page)
    console.log(engine.name(), 'mobile topic search passed')
  } finally {
    await browser.close()
  }
}
