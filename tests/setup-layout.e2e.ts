import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Locator, type Page } from 'playwright'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const output = 'evidence/ux-audit/after'
const desktop = [[1280, 640], [1366, 768], [1440, 900], [851, 720]] as const
const channel = process.env.DEMO_CHROME_CHANNEL
const browser = await chromium.launch(channel ? { channel } : {})

function setupDialog(page: Page) {
  return page.getByRole('dialog', { name: 'Set up your solo quiz', exact: true })
}

async function openSetup(page: Page) {
  const trigger = page.getByTestId('custom-solo')
  await trigger.click()
  const dialog = setupDialog(page)
  await dialog.waitFor()
  assert.equal(await dialog.getAttribute('data-testid'), 'quiz-setup')
  assert.ok(await dialog.evaluate(element => element.matches('dialog:modal')))
  return dialog
}

async function verifyLayout(dialog: Locator, background: number, label: string) {
  const layout = await dialog.evaluate(element => {
    const body = element.querySelector('.setup-body')!
    const pinned = Array.from(element.querySelectorAll(
      'h1, [data-testid="setup-cancel"], [data-testid="setup-reset"], [data-testid="setup-submit"]',
    ))
    return {
      pinned: pinned.map(control => {
        const rect = control.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0 && rect.top >= -1 && rect.bottom <= innerHeight + 1
          && rect.left >= -1 && rect.right <= innerWidth + 1
      }),
      pageScroll: window.scrollY,
      dialogOverflow: element.scrollHeight - element.clientHeight,
      bodyOverflow: body.scrollHeight - body.clientHeight,
      bodyScroll: body.scrollTop,
    }
  })
  assert.deepEqual(layout.pinned, [true, true, true, true], label)
  assert.equal(layout.pageScroll, background, label)
  assert.ok(layout.dialogOverflow <= 1, label)
  return layout
}

try {
  await mkdir(output, { recursive: true })
  for (const [width, height] of desktop) {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.goto(url)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    const dialog = await openSetup(page)
    const background = await page.evaluate(() => window.scrollY)
    const body = dialog.locator('.setup-body')
    for (const edition of ['global', 'geo', 'ng']) {
      const label = `${width}x${height}-${edition}`
      await dialog.getByTestId('edition-' + edition).click()
      await body.evaluate(element => { element.scrollTop = 0 })
      const opened = await verifyLayout(dialog, background, label)
      if (edition === 'global' || edition === 'geo') {
        await page.screenshot({ path: `${output}/${label}-opened.png`, animations: 'disabled' })
      }
      await body.evaluate(element => { element.scrollTop = element.scrollHeight })
      const scrolled = await verifyLayout(dialog, background, label + ' after scroll')
      if (opened.bodyOverflow > 1) assert.ok(scrolled.bodyScroll > 0, label)
      if (edition === 'global' || edition === 'geo') {
        await page.screenshot({ path: `${output}/${label}-scrolled.png`, animations: 'disabled' })
      }
    }

    const trigger = page.getByTestId('custom-solo')
    await dialog.getByTestId('setup-cancel').click()
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate(element => document.activeElement === element))
    await openSetup(page)
    const search = dialog.getByTestId('topic-search')
    await search.fill('zzzzzz')
    assert.match(await dialog.getByRole('status').filter({ hasText: 'No matching topics' }).innerText(), /No matching topics/)
    await search.press('Escape')
    assert.equal(await search.inputValue(), '')
    assert.ok(await dialog.isVisible())
    await search.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await trigger.evaluate(element => document.activeElement === element))
    await page.close()
  }

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await page.goto(url)
  await page.getByTestId('custom-solo').click()
  const setup = page.getByRole('dialog', { name: 'Custom solo', exact: true })
  await setup.waitFor()
  assert.equal(await setup.getAttribute('data-testid'), 'quiz-setup')
  assert.ok(await setup.evaluate(element => element.matches('dialog:modal')))
  assert.equal(await page.locator('dialog:modal').count(), 1)
  await setup.getByTestId('setup-rules').click()
  const rules = page.getByRole('dialog', { name: 'Game settings' })
  await rules.getByTestId('count-5').click()
  assert.equal(await page.locator('dialog:modal').count(), 1)
  await rules.getByTestId('setup-done').click()
  await rules.waitFor({ state: 'hidden' })
  await setup.waitFor()
  await page.setViewportSize({ width: 1366, height: 768 })
  const dialog = setupDialog(page)
  await dialog.waitFor()
  assert.equal(await dialog.getByTestId('count-5').getAttribute('aria-pressed'), 'true')
  await page.setViewportSize({ width: 390, height: 844 })
  await dialog.waitFor({ state: 'hidden' })
  assert.match(await setup.getByTestId('setup-rules').innerText(), /5 questions/)
  assert.equal(await page.locator('dialog:modal').count(), 1)
  await page.close()
} finally {
  await browser.close()
}
