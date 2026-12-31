import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'
import type { Daily } from '../shared/social.ts'

const target = process.env.DEMO_URL
const worker = target ? undefined : await unstable_dev('server/index.ts', {
  port: 0, local: true, persist: false, vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true }, logLevel: 'error',
})
const origin = worker ? 'http://' + worker.address + ':' + worker.port : new URL(target!).origin
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []
async function open(url: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height }, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  page.setDefaultTimeout(target ? 15000 : 5000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.getByTestId('daily').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function capture(page: Page, name: string) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
  await page.screenshot({ path: 'evidence/social/' + name + '.png', fullPage: true, animations: 'disabled' })
}

async function finish(page: Page, cards: Daily['cards'], score: number) {
  const order: string[][] = []
  for (const [i, card] of cards.entries()) {
    const prompt = page.getByTestId('prompt')
    await prompt.waitFor()
    assert.equal(await prompt.textContent(), card.prompt)
    const answers = page.getByTestId('answer')
    const options = await answers.allInnerTexts()
    order.push(options)
    const correct = options.findIndex(o => o.endsWith(card.options[card.correct]))
    assert(correct >= 0)
    await answers.nth(i < score ? correct : (correct+1)%4).click()
    await page.getByTestId('next').click()
  }
  await page.getByTestId('finished').waitFor()
  assert.match(await page.getByTestId('finished').innerText(), new RegExp(score + ' out of ' + cards.length))
  return order
}

try {
  await mkdir('evidence/social', { recursive: true })
  const page = await open(origin, 360, 640)
  const metrics = []
  for (const [width, height] of [[375, 667], [1280, 640], [1366, 768], [360, 640]]) {
    await page.setViewportSize({ width, height })
    metrics.push({ width, height, bottom: await page.locator('.action').last().evaluate(el => el.getBoundingClientRect().bottom) })
  }
  console.log(JSON.stringify(metrics))
  await capture(page, 'home')
  const { cards } = await (await fetch(origin + '/api/daily')).json() as Daily
  await page.getByTestId('daily').click()
  // Both tabs start before either one has saved a result.
  const stale = await page.context().newPage()
  stale.on('pageerror', error => errors.push(error.message))
  await stale.goto(origin)
  await stale.getByTestId('daily').click()
  await stale.getByTestId('prompt').waitFor()
  await page.bringToFront()
  const first = await finish(page, cards, 9)
  await page.getByText('Copy grid').waitFor()
  await capture(page, 'daily')
  await page.getByText('Copy grid').click()
  const grid = await page.evaluate(() => navigator.clipboard.readText())
  assert(grid.includes('🟩🟩🟩🟩🟩\n🟩🟩🟩🟩⬜\n9/10'))
  const points = Number(await page.getByTestId('score').textContent())
  assert(points > 900 && points <= 1800)
  assert(grid.includes(points + ' points'))
  assert(!cards.some(c => grid.includes(c.prompt)))
  await page.getByTestId('challenge-create').click()
  const link = await page.getByLabel('Challenge link').inputValue()
  const whatsapp = await page.getByRole('link', { name: 'Share challenge on WhatsApp' }).getAttribute('href')
  assert(whatsapp && new URL(whatsapp).searchParams.get('text')?.includes(link))
  assert.equal(new URL(link).origin, 'https://quizbolt.didagou.workers.dev')
  assert(grid.endsWith('https://quizbolt.didagou.workers.dev/?daily=1'))
  // Local Durable Objects are deliberately separate from production.
  const friend = await open(origin + '/' + new URL(link).search, 1280, 800)
  await friend.getByTestId('challenge-accept').waitFor()
  await friend.getByText('Beat ' + points + ' points').waitFor()
  await capture(friend, 'invite')
  await friend.getByTestId('challenge-accept').click()
  assert.notDeepEqual(await finish(friend, cards, 10), first)
  assert.match(await friend.getByTestId('finished').innerText(), /You won!/)
  await friend.getByTestId('challenge-create').click()
  assert.notEqual(await friend.getByLabel('Challenge link').inputValue(), link)
  await capture(friend, 'winner')
  await page.reload()
  await page.getByRole('button', { name: 'My stats', exact: true }).click()
  await page.getByText('Last quiz', { exact: false }).click()
  await capture(page, 'stats')
  await page.getByTestId('retry-misses').click()
  await finish(page, cards.slice(-1), 1)
  await page.getByText('Back to home').click()
  await page.getByTestId('daily').click()
  await finish(page, cards, 0)
  assert.match(await page.getByTestId('finished').innerText(), /Practice complete/)
  assert.match(await page.getByTestId('finished').innerText(), /9\/10/)
  await stale.bringToFront()
  await finish(stale, cards, 10)
  await stale.getByText(/Practice complete/).waitFor()
  assert.match(await stale.getByTestId('finished').innerText(), /9\/10/)
  await page.reload()
  const latest = await page.evaluate(() => JSON.parse(localStorage.getItem('quizbolt-progress-v1')!))
  assert.equal(latest.games, 4)
  assert.equal(latest.daily.score, 9)
  assert.equal(latest.daily.points, points)
  assert.equal(latest.daily.streak, 1)
  assert.deepEqual(latest.answers, { right: 20, total: 31 })

  // Deny writes to the main store. Reload must keep the session's first grid.
  const restricted = await open(origin, 360, 640)
  await restricted.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (this === localStorage && key === 'quizbolt-progress-v1') throw new Error('Storage unavailable')
      original.call(this, key, value)
    }
  })
  await restricted.reload()
  await restricted.getByTestId('daily').click()
  await finish(restricted, cards, 3)
  await restricted.getByText('Copy grid').waitFor()
  await restricted.reload()
  await restricted.getByRole('button', { name: 'My stats', exact: true }).click()
  await restricted.getByText(/Storage unavailable/).waitFor()
  await restricted.getByLabel('First daily score').getByText('3/10').waitFor()
  assert.deepEqual(errors, [])
  assert(metrics.every(m => m.bottom <= m.height))
  console.log(JSON.stringify({ daily: true, streak: true, reshared: true, savedRetry: true, crossTab: true, storageFallback: true }))
} finally {
  await browser.close()
  await worker?.stop()
}
