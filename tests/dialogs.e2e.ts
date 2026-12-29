import assert from 'node:assert/strict'
import { chromium, webkit, type Locator, type Page } from 'playwright'
import type { Card } from '../shared/protocol.ts'
import { closeSetupSheet, openSetupSheet } from './setup-sheets.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const cards: Card[] = Array.from({ length: 10 }, (_, index) => ({
  category: 'Science & Natural History',
  prompt: `Which planet has the most prominent ring system? (Set ${index + 1})`,
  options: ['Saturn', 'Earth', 'Mars', 'Mercury'],
  correct: 0,
  explanation: 'Saturn’s rings contain vast numbers of ice and rock particles that orbit the planet. '.repeat(30).trim(),
  source: 'trivia',
}))

async function sheetBox(page: Page, modal: Locator) {
  await modal.waitFor()
  const box = (await modal.boundingBox())!
  const { width, height } = page.viewportSize()!
  assert.ok(Math.abs(box.width - Math.min(width, 600)) <= 1, 'sheet uses all available width up to 600px')
  assert.ok(Math.abs(2 * box.x + box.width - width) <= 1, 'sheet is centered horizontally')
  assert.ok(Math.abs(box.y + box.height - height) <= 1, 'sheet hugs the bottom edge')
  assert.ok(box.y > 8, 'sheet leaves room for a backdrop tap')
  assert.equal(await modal.locator('.sheet-content').count(), 1)
  return box
}

async function assertCentered(page: Page, modal: Locator) {
  await modal.waitFor()
  const box = (await modal.boundingBox())!
  const { width, height } = page.viewportSize()!
  assert.ok(Math.abs(2 * box.x + box.width - width) <= 1, 'desktop dialog is centered horizontally')
  assert.ok(Math.abs(2 * box.y + box.height - height) <= 1, 'desktop dialog is centered vertically')
}

async function assertPinnedWhileScrolling(modal: Locator, heading: Locator, action: Locator, scroll: () => Promise<void>) {
  const content = modal.locator('.sheet-content')
  const before = [await heading.boundingBox(), await action.boundingBox()]
  const viewportHeight = modal.page().viewportSize()!.height
  assert.ok(before.every(box => box && box.y >= 0 && box.y + box.height <= viewportHeight),
    'sheet heading and action are visible')
  await scroll()
  assert.ok(await content.evaluate(element => element.scrollTop > 0), 'sheet body scrolls')
  assert.ok(await modal.evaluate(element => element.scrollTop === 0), 'dialog itself stays still')
  assert.deepEqual([await heading.boundingBox(), await action.boundingBox()], before, 'sheet heading and action stay in place')
}

// Playwright only exposes tap across browsers. Use Chromium's real touch input
// for a pan, including compositor scrolling and pointer cancellation.
async function swipe(page: Page, x: number, start: number) {
  const session = await page.context().newCDPSession(page)
  for (let y = start; y >= start - 200; y -= 20) {
    await session.send('Input.dispatchTouchEvent', {
      type: y === start ? 'touchStart' : 'touchMove', touchPoints: [{ x, y }],
    })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

async function verify(page: Page, touchPan: boolean) {
  page.setDefaultTimeout(5000)
  await page.route('**/api/solo*', route => route.fulfill({ json: cards }))
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // Keep a scrollable background even when the home page fits this phone.
  await page.addStyleTag({ content: 'body { padding-bottom: 120vh }' })
  const help = page.getByRole('button', { name: 'How to play' })
  const modal = page.locator('dialog:modal')
  const scroll = () => page.evaluate(() => scrollY)
  await help.focus()
  await page.evaluate(() => scrollTo(0, 12))
  await page.keyboard.press('Enter')
  const box = await sheetBox(page, modal)
  assert.equal(await scroll(), 12)
  assert.ok(await modal.evaluate(d => d.clientHeight === d.scrollHeight))

  async function wheel(x: number, y: number) {
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, 600)
    await page.waitForTimeout(200)
  }
  const content = (await modal.locator('.sheet-content').boundingBox())!
  const x = box.x + box.width / 2
  const y = content.y + content.height / 2
  if (touchPan) await swipe(page, x, y)
  await wheel(x, y)
  await wheel(x, 8)
  assert.equal(await scroll(), 12)

  const padding = await modal.evaluate((dialog, y) => {
    const box = dialog.getBoundingClientRect()
    const inset = parseFloat(getComputedStyle(dialog).paddingLeft)
    const x = box.left + Math.min(4, inset / 2)
    return { x, hit: inset > 0 && document.elementFromPoint(x, y) === dialog }
  }, y)
  assert.ok(padding.hit, 'test point hits bare sheet padding')
  await page.touchscreen.tap(padding.x, y)
  assert.equal(await modal.count(), 1, 'tapping sheet padding keeps the dialog open')

  assert.ok(await modal.evaluate((dialog, point) =>
    dialog.querySelector('.sheet-content')!.contains(document.elementFromPoint(point.x, point.y)), { x, y }),
    'drag starts inside the sheet body')
  for (const [start, end] of [[{ x, y }, { x, y: 8 }], [{ x, y: 8 }, { x: x + 60, y: 8 }]]) {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 8 })
    await page.mouse.up()
    assert.equal(await modal.count(), 1, 'drag must not dismiss')
  }
  await page.touchscreen.tap(x, 8)
  await modal.waitFor({ state: 'hidden' })
  assert.equal(await scroll(), 12)
  assert.ok(await help.evaluate(button => document.activeElement === button))

  const settings = page.getByTestId('settings')
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 640 })
    await settings.press('Enter')
    if (width === 320) await sheetBox(page, modal)
    else await assertCentered(page, modal)
    const timer = modal.getByTestId('solo-timer')
    await timer.check()
    await modal.getByRole('button', { name: 'Close settings' }).click()
    await modal.waitFor({ state: 'hidden' })
    assert.ok(await settings.evaluate(button => document.activeElement === button))
    await settings.click()
    assert.ok(await timer.isChecked())
    await timer.uncheck()
    await modal.getByTestId('done').click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await settings.click()
  await sheetBox(page, modal)
  // A cancel guard (e.g. saving room settings) must also veto backdrop taps.
  await modal.evaluate(dialog => dialog.addEventListener('cancel', event => event.preventDefault(), { once: true }))
  await page.touchscreen.tap(180, 8)
  assert.equal(await modal.count(), 1)
  await page.touchscreen.tap(180, 8)
  await modal.waitFor({ state: 'hidden' })

  await page.setViewportSize({ width: 850, height: 640 })
  await help.click()
  await sheetBox(page, modal)
  await page.setViewportSize({ width: 851, height: 640 })
  await assertCentered(page, modal)
  await page.setViewportSize({ width: 932, height: 430 })
  await sheetBox(page, modal)
  await page.setViewportSize({ width: 390, height: 390 })
  await sheetBox(page, modal)
  const contentBox = (await modal.locator('.sheet-content').boundingBox())!
  const wheelContent = () => wheel(190, contentBox.y + contentBox.height / 2)
  const shortPageScroll = await scroll()
  await assertPinnedWhileScrolling(modal, modal.getByRole('heading', { name: 'How to play' }),
    modal.getByRole('button', { name: 'Credits' }), wheelContent)
  await wheelContent()
  assert.equal(await scroll(), shortPageScroll)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  await wheel(190, 200)
  assert.ok(await scroll() > shortPageScroll, 'page can scroll after Escape')

  await page.setViewportSize({ width: 390, height: 640 })
  const customSolo = page.getByTestId('custom-solo')
  await customSolo.click()
  const setup = page.getByRole('dialog', { name: 'Custom solo', exact: true })
  await sheetBox(page, setup)
  assert.equal(await modal.count(), 1)
  for (const section of ['categories', 'topics'] as const) {
    const sheet = await openSetupSheet(page, section)
    await sheetBox(page, sheet)
    await closeSetupSheet(sheet)
  }
  await page.getByTestId('edition-ng').click()
  const packs = await openSetupSheet(page, 'packs')
  await sheetBox(page, packs)
  await closeSetupSheet(packs)
  const sheet = await openSetupSheet(page, 'rules')
  await sheetBox(page, sheet)
  assert.ok(await sheet.getByRole('heading', { name: 'Game settings' }).evaluate(el => el === document.activeElement))
  await page.touchscreen.tap(180, 8)
  await sheet.waitFor({ state: 'hidden' })
  await sheetBox(page, setup)
  assert.ok(await page.getByTestId('setup-rules').evaluate(el => el === document.activeElement))
  assert.equal(await modal.count(), 1)
  await page.touchscreen.tap(180, 8)
  await setup.waitFor({ state: 'hidden' })
  assert.ok(await customSolo.evaluate(button => document.activeElement === button))
  await customSolo.click()
  await openSetupSheet(page, 'rules')
  await page.setViewportSize({ width: 932, height: 430 })
  await sheetBox(page, page.getByRole('dialog', { name: 'Game settings' }))
  await page.setViewportSize({ width: 1100, height: 640 })
  await assertCentered(page, page.getByRole('dialog', { name: 'Set up your solo quiz', exact: true }))
  assert.equal(await modal.count(), 1)
  await page.mouse.click(10, 300)
  await page.getByTestId('quiz-setup').waitFor({ state: 'detached' })
  assert.ok(await customSolo.evaluate(button => document.activeElement === button))
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'visible')

  await page.setViewportSize({ width: 390, height: 640 })
  await page.getByTestId('solo').click()
  await page.getByTestId('prompt').waitFor()
  await page.getByRole('button', { name: 'Leave quiz' }).click()
  const exit = page.getByRole('dialog', { name: 'Leave this quiz?' })
  await sheetBox(page, exit)
  const stay = exit.getByRole('button', { name: 'Stay' })
  assert.ok(await stay.evaluate(button => document.activeElement === button))
  await stay.click()
  await exit.waitFor({ state: 'hidden' })

  await page.getByTestId('answer').filter({ hasText: 'Saturn' }).click()
  await page.getByRole('button', { name: 'Show full explanation' }).click()
  const explanation = page.getByRole('dialog', { name: 'Answer explanation' })
  await sheetBox(page, explanation)
  const body = explanation.locator('.sheet-content')
  assert.ok((await body.innerText()).includes(cards[0].explanation))
  const close = explanation.getByRole('button', { name: 'Close' })
  await assertPinnedWhileScrolling(explanation, explanation.getByRole('heading'), close,
    () => body.evaluate(element => { element.scrollTop = element.scrollHeight }))
  await close.click()
  await explanation.waitFor({ state: 'hidden' })
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { channel: process.env.DEMO_CHROME_CHANNEL } : {})
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
    await verify(page, engine === chromium)
    console.log(engine.name(), 'dialog gestures passed')
  } finally {
    await browser.close()
  }
}
