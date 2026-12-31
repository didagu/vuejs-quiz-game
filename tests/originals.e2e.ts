import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'
import { curatedCards } from '../server/curated.ts'
import { defaultSettings } from '../shared/settings.ts'

const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const url = process.env.DEMO_URL ?? 'http://' + worker!.address + ':' + worker!.port

async function setup(page: Page, live: boolean, pack: string) {
  await page.getByTestId(live ? 'custom-live' : 'custom-solo').click()
  await page.getByTestId('edition-curated').click()
  await page.getByTestId('pack-' + pack).click()
  await page.getByTestId('availability').filter({ hasText: live ? '10 fresh' : '20 fresh' }).waitFor()
  if (!live) {
    await page.getByTestId('setup-rules').click()
    await page.getByTestId('count-5').click()
    await page.getByTestId('setup-done').click()
  }
  await page.getByTestId('setup-submit').click()
}

async function answer(page: Page, live: boolean, pack: string) {
  const prompt = await page.getByTestId('prompt').innerText()
  const cards = curatedCards(live ? 'live' : 'solo', { ...defaultSettings(live), edition: 'curated', pack })
  const card = cards.find(item => item.prompt === prompt)
  assert.ok(card, prompt)
  const choices = page.getByTestId('answer')
  const index = (await choices.locator('span').allTextContents()).indexOf(card.options[card.correct])
  assert.ok(index >= 0)
  await choices.nth(index).click()
  return prompt
}

try {
  const solo = await browser.newPage({ viewport: { width: 375, height: 812 } })
  const host = await browser.newPage()
  const guest = await browser.newPage()
  await Promise.all([solo, host, guest].map(page => {
    page.setDefaultTimeout(process.env.DEMO_URL ? 15000 : 6000)
    return page.goto(url)
  }))
  await setup(solo, false, 'family')
  for (let i = 0; i < 5; i++) {
    await answer(solo, false, 'family')
    await solo.getByTestId('next').click()
  }
  assert.match(await solo.getByTestId('finished').innerText(), /5 out of 5/)
  await host.getByTestId('create').click()
  await host.getByTestId('name').fill('Host')
  await host.getByTestId('submit').click()
  await guest.getByTestId('join').click()
  await guest.getByTestId('code').fill(await host.getByTestId('room-code').innerText())
  await guest.getByTestId('name').fill('Guest')
  await guest.getByTestId('submit').click()
  await setup(host, true, 'service')
  await guest.getByTestId('room-settings').filter({ hasText: 'NYSC Chronicles' }).waitFor()
  await host.getByTestId('start').click()
  const prompts = await Promise.all([host, guest].map(page => answer(page, true, 'service')))
  assert.equal(prompts[0], prompts[1])
  await guest.getByTestId('score').filter({ hasText: /^(?:1\d{2}|200)$/ }).waitFor()
  console.log(JSON.stringify({ family: '5/5', liveService: 'matched', players: 2 }))
} finally {
  await browser.close()
  await worker?.stop()
}
