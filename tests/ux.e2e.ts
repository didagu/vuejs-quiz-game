import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'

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

try {
  for (const [width, height] of [[360, 640], [375, 667], [1280, 640], [1366, 768]]) {
    const page = await open(width, height)
    const actions = await page.locator('.action').evaluateAll(items => items.map(item => item.getBoundingClientRect().bottom))
    assert.equal(actions.length, 4)
    assert(actions.every(bottom => bottom <= height), JSON.stringify({ width, height, actions }))
    await button(page, 'Contact').click()
    await page.getByText('GitHub issues are public.').waitFor()
    assert.equal(await page.getByRole('link').getAttribute('href'), 'https://github.com/didagu/quizbolt/issues/new')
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
    if (width < 850) {
      await page.getByTestId('setup-rules').click()
      await page.goBack()
      await page.getByTestId('setup-done').waitFor({ state: 'hidden' })
      await page.getByTestId('quiz-setup').waitFor()
    }
    await page.goBack()
    await page.getByTestId('solo').click()
    await page.getByTestId('prompt').waitFor()
    await checkExit(page)
    await page.close()
  }

  const host = await open(375, 667)
  await host.getByTestId('create').click()
  await host.getByTestId('name').fill('Host')
  await host.getByTestId('submit').click()
  const code = await host.getByTestId('room-code').innerText()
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
  await guest.getByTestId('join').click()
  await guest.getByTestId('name').fill('Guest')
  await guest.getByTestId('code').fill(code)
  await guest.getByTestId('submit').click()
  await host.locator('li').nth(1).waitFor()
  assert(await host.getByTestId('start').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight))
  await host.getByTestId('start').click()
  await guest.getByTestId('prompt').waitFor()
  await guest.reload()
  await button(guest, 'Scores').click()
  await guest.getByRole('timer').waitFor()
  await guest.getByRole('button', { name: /Back to quiz/ }).click()
  await checkExit(guest)
  await host.getByTestId('alone').waitFor()
  assert.deepEqual(errors, [])
  console.log('Passed home, information, retry, settings, Back, solo and room exits, clipboard and Scores')
} finally {
  await browser.close()
}
