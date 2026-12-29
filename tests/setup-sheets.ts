import assert from 'node:assert/strict'
import type { Locator, Page } from 'playwright'

export async function openSetupSheet(page: Page, section: 'categories' | 'packs' | 'rules' | 'topics') {
  await page.getByTestId('setup-' + section).click()
  const sheet = page.locator('dialog:modal:has([data-testid="setup-done"])')
  await sheet.waitFor()
  assert.equal(await page.locator('dialog:modal').count(), 1)
  return sheet
}

export async function closeSetupSheet(sheet: Locator) {
  await sheet.getByTestId('setup-done').click()
  await sheet.waitFor({ state: 'hidden' })
}

export async function verifyMobileRules(page: Page, seconds: number) {
  const summary = page.getByTestId('setup-rules')
  await summary.waitFor()
  const timer = seconds ? seconds + 's each' : 'No timer'
  assert.ok((await summary.innerText()).includes(`5 questions · ${timer} · Mixed`))
  const sheet = await openSetupSheet(page, 'rules')
  assert.equal(await sheet.getByTestId('count-5').getAttribute('aria-pressed'), 'true')
  assert.equal(await sheet.getByTestId('seconds-' + seconds).getAttribute('aria-pressed'), 'true')
  return sheet
}
