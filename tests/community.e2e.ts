import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Locator, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'
import { deck } from '../shared/questions.ts'
import { cardKey } from '../shared/sample.ts'
import { emptyProgress } from '../src/progress.ts'

const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const server = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  port: 0, local: true, persist: false, vars: { TRIVIA_URL: 'off' }, logLevel: 'error',
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const origin = server ? 'http://' + server.address + ':' + server.port : process.env.DEMO_URL!
const errors: string[] = []
const locator = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })

async function capture(page: Page, dialog: Locator, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), undefined, { timeout: 1500 }).catch(() => {})
  assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight + 1))
  await page.screenshot({ path: 'evidence/community/' + name + '.png', animations: 'disabled' })
}

try {
  await mkdir('evidence/community', { recursive: true })
  for (const [width, height] of [[360, 640], [1280, 800]]) {
    const page = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' })
    page.setDefaultTimeout(6000)
    page.on('pageerror', e => errors.push(e.message))
    const statuses = [400, 429, 503, 201, 409]
    const sent: unknown[] = []
    await page.route('**/api/community**', async route => {
      const request = route.request()
      assert.equal(request.method(), 'POST')
      assert.equal(request.headers()['content-type'], 'application/json')
      sent.push(request.postDataJSON())
      await route.fulfill({ status: statuses.shift()!, json: { id: 'stub' } })
    })
    const card = deck(1)[0]
    const item = { ...card, questionId: undefined, revision: 2, answer: card.options[card.correct], choice: null, status: 'missed' as const }
    const progress = { ...emptyProgress(), games: 1, last: { id: 'test', review: [item] } }
    await page.addInitScript(value => localStorage.setItem('quizbolt-progress-v1', JSON.stringify(value)), progress)
    await page.goto(origin)
    await page.getByTestId('suggest-question').click()
    const form = page.getByRole('dialog', { name: 'Suggest a Naija question' })
    await capture(page, form, 'question-' + width)
    const data = { kind: 'submission', category: 'places', difficulty: 'easy', consent: true,
      prompt: 'Which city is the capital of Nigeria?', answer: 'Abuja', wrong: ['Kano', 'Lagos', 'Jos'],
      explanation: 'Abuja became the capital in 1991.', reference: 'https://example.org/facts' }
    await form.getByLabel('Category').selectOption(data.category)
    await form.getByLabel('Difficulty').selectOption(data.difficulty)
    await form.getByLabel('Question', { exact: true }).fill(data.prompt)
    await form.getByLabel('Correct answer').fill(data.answer)
    for (let i = 0; i < 3; i++) await form.getByLabel('Wrong answer ' + (i + 1)).fill(data.wrong[i])
    await form.getByLabel('Why is the answer correct?').fill(data.explanation)
    await form.getByLabel('Public source link').fill(data.reference)
    const submit = locator(form, 'Send for review')
    await submit.click()
    assert.equal(sent.length, 0)
    await form.getByRole('checkbox').check()
    await form.getByLabel('Wrong answer 1').fill('ABUJA')
    await submit.click()
    await form.getByText('Use four different answers.').waitFor()
    await form.getByLabel('Wrong answer 1').fill('Kano')
    await form.getByLabel('Public source link').fill('http://example.org/facts')
    await submit.click()
    await form.getByText(/Use a public source link/).waitFor()
    await form.getByLabel('Public source link').fill(data.reference)
    for (const expected of [/Check the details/, /Too many requests/, /Couldn’t confirm delivery/]) {
      await submit.click()
      await form.getByText(expected).waitFor()
      assert.equal(await form.getByLabel('Correct answer').inputValue(), data.answer)
    }
    await submit.click()
    await form.getByRole('status').waitFor()
    assert.deepEqual(sent, Array(4).fill(data))
    await locator(form, 'Done').click()
    await locator(page, 'Contact').click()
    await page.getByTestId('suggest-question').click()
    assert.equal(await form.getByLabel('Correct answer').inputValue(), '')
    await locator(form, 'Close form').click()
    await locator(page, 'Back').click()
    await locator(page, 'My stats').click()
    await page.locator('summary').filter({ hasText: 'Last quiz' }).click()
    await page.getByTestId('report-question').click()
    const report = page.getByRole('dialog', { name: 'Report question' })
    await report.getByLabel('What’s wrong?').selectOption('unclear')
    await report.getByLabel('Correction or source').fill('Please clarify the wording.')
    await capture(page, report, 'report-' + width)
    await locator(report, 'Send report').click()
    await report.getByText(/already have this report/).waitFor()
    assert.deepEqual(sent[4], { kind: 'report', questionId: cardKey(item), revision: 2,
      prompt: item.prompt, answer: item.answer, reason: 'unclear', note: 'Please clarify the wording.' })
    await locator(report, 'Done').click()
    assert(await locator(page, 'Reported').isDisabled())
    assert.equal(sent.length, 5)
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ viewports: [360, 1280], mocked: [400, 429, 503, 201, 409], errors }))
} finally {
  await browser.close()
  await server?.stop()
}
