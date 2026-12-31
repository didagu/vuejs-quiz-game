import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, devices, type Page } from 'playwright'
import type { Card, Question, ServerMessage, State } from '../shared/protocol.ts'
import { extraFlags } from '../server/extra-flags.ts'
import { world } from '../server/world.ts'
import { closeSetupSheet, openSetupSheet, verifyMobileRules } from './setup-sheets.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const output = 'evidence/geography'
const packs = ['world', 'flags', 'capitals', 'countries', 'nigeria'] as const
type Pack = typeof packs[number]
const errors: string[] = []
const countries = new Map([...world, ...extraFlags].map(([code, country]) => [code, country.replace(/^the /i, '')]))
const categories = {
  flags: 'World flags',
  capitals: 'World capitals',
  countries: 'Countries',
  nigeria: 'Nigerian states',
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflows')
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true, animations: 'disabled' })
}

async function verifyPackChanges(page: Page, mobile: boolean, live: boolean) {
  const click = (id: string) => page.getByTestId(id).click()
  const pool = async (pack: Pack, expected: string) => {
    await click('pack-' + pack)
    await page.getByTestId('availability').filter({ hasText: '· ' + expected }).waitFor()
  }
  await pool('flags', '210 total flags')
  await pool('countries', '156 total countries')
  let requests = 0
  const track = (request: import('playwright').Request) => {
    const url = new URL(request.url())
    if (url.pathname === '/api/availability' && JSON.parse(url.searchParams.get('settings')!).pack === 'flags') requests++
  }
  page.on('request', track)
  await click('pack-flags')
  const status = page.getByTestId('availability')
  assert.match(await status.innerText(), /· 210 total flags/)
  await click('setup-cancel')
  await click(live ? 'custom-live' : 'custom-solo')
  await click('edition-geo')
  await click('pack-flags')
  assert.match(await status.innerText(), /· 210 total flags/)
  await page.waitForTimeout(350) // Allow the request debounce to expire.
  page.off('request', track)
  assert.equal(requests, 0)
  const rules = mobile ? await openSetupSheet(page, 'rules') : undefined
  await (rules ?? page).getByTestId('difficulty-hard').click()
  if (rules) await closeSetupSheet(rules)
  const hard = world.filter(row => row[3] === 'hard').length
  const hardFlags = hard + extraFlags.filter(row => row[2] === 'hard').length
  await pool('flags', hardFlags + ' total flags')
  await pool('countries', hard + ' total countries')
  await pool('capitals', hard + ' total countries')
  await pool('nigeria', '36 total states')
  await click('pack-nigeria')
  await pool('flags', hardFlags + ' total flags')
  assert.match(await page.getByTestId('clear-levels').innerText(), /Hard/i)
  await click('clear-levels')
  await pool('flags', '210 total flags')
  await pool('world', '156 total countries')
}

async function setup(page: Page, pack: Pack, live: boolean) {
  await page.getByTestId(live ? 'custom-live' : 'custom-solo').click()
  await page.getByTestId('edition-global').click()
  const mobile = await page.evaluate(() => matchMedia('(max-width: 850px)').matches)
  const categorySheet = mobile ? await openSetupSheet(page, 'categories') : undefined
  await (categorySheet ?? page).getByTestId('category-science').click()
  if (categorySheet) await closeSetupSheet(categorySheet)
  await page.getByTestId('edition-geo').click()
  assert.equal(await page.getByTestId('pack-world').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByTestId('topic-search').count(), 0)
  for (const name of packs) await page.getByTestId(`pack-${name}`).waitFor()
  if (pack === 'flags') await verifyPackChanges(page, mobile, live)
  if (pack !== 'world') await page.getByTestId(`pack-${pack}`).click()
  assert.equal(await page.getByTestId(`pack-${pack}`).getAttribute('aria-pressed'), 'true')
  const captureSetup = mobile && !live && pack === 'world'
  if (captureSetup) await capture(page, 'mobile-setup')
  const rules = mobile ? await openSetupSheet(page, 'rules') : undefined
  const ruleOptions = rules ?? page
  assert.equal(await ruleOptions.getByTestId('seconds-0').count(), live ? 0 : 1)
  const seconds = live ? 30 : 0
  assert.equal(await ruleOptions.getByTestId('difficulty-mixed').count(), pack === 'nigeria' ? 0 : 1)
  await ruleOptions.getByTestId('count-5').click()
  await ruleOptions.getByTestId('seconds-' + seconds).click()
  if (rules) await closeSetupSheet(rules)
  if (captureSetup || (mobile && live)) {
    const reopenedRules = await verifyMobileRules(page, seconds)
    await capture(page, live ? 'host-rules' : 'mobile-rules')
    await closeSetupSheet(reopenedRules)
  }
  if (mobile && live) await capture(page, 'host-setup')
  await page.getByTestId('setup-submit').click()
}

async function verifyQuestion(page: Page, question: Question, pack: Pack) {
  assert.equal(question.source, 'geography')
  const prompt = page.getByTestId('prompt')
  await prompt.filter({ hasText: question.prompt }).waitFor()
  assert.equal((await prompt.innerText()).trim(), question.prompt)
  const options = await page.getByTestId('answer').locator('span').allTextContents()
  assert.deepEqual(options, question.options)
  assert.equal(new Set(options).size, 4)
  assert.equal(await page.getByRole('link', { name: 'View question source' }).count(), 0)

  const flag = page.getByTestId('question-flag')
  if (pack === 'flags') assert.ok(question.flag)
  if (pack !== 'world' && pack !== 'flags') assert.equal(question.flag, undefined)
  if (pack === 'world') assert.ok([categories.flags, categories.countries, categories.capitals].includes(question.category))
  else assert.equal(question.category, categories[pack])
  if (question.flag) {
    assert.match(question.flag, /^[a-z]{2}$/)
    const country = countries.get(question.flag)
    assert.ok(country, 'Unknown flag code ' + question.flag)
    await flag.waitFor()
    assert.equal(await flag.getAttribute('src'), '/flags/' + question.flag + '.svg')
    await flag.evaluate((element: HTMLImageElement) => element.decode())
    assert.ok(!((await flag.getAttribute('alt')) ?? '').toLowerCase().includes(country.toLowerCase()))
    return country
  }
  assert.equal(await flag.count(), 0)
}

async function reveal(page: Page, correct: number, reference: string, score: number) {
  const link = page.getByRole('link', { name: 'View question source' })
  await link.waitFor()
  assert.match(reference, /^https:\/\//)
  assert.equal(await link.getAttribute('href'), reference)
  assert.equal(await page.locator('[data-testid="answer"]:disabled').count(), 4)
  assert.match(await page.getByTestId('answer').nth(correct).getAttribute('class') ?? '', /\bmint\b/)
  assert.equal(Number(await page.getByTestId('score').innerText()), score)
}

async function solo(page: Page) {
  const scores: Partial<Record<Pack, number>> = {}
  for (const pack of packs) {
    const response = page.waitForResponse(result => new URL(result.url()).pathname === '/api/solo')
    await setup(page, pack, false)
    const result = await response
    assert.ok(result.ok())
    const settings = JSON.parse(new URL(result.url()).searchParams.get('settings') ?? '{}')
    assert.equal(settings.edition, 'geo')
    assert.equal(settings.pack, pack)
    const cards: Card[] = await result.json()
    assert.ok(cards.length >= 5 && cards.length <= 25)
    const seen = new Set<Card>()
    let soloScore = 0
    for (let round = 1; round <= 5; round++) {
      const prompt = (await page.getByTestId('prompt').innerText()).trim()
      const options = await page.getByTestId('answer').locator('span').allTextContents()
      const flagPath = await page.getByTestId('question-flag').evaluateAll(images => images[0]?.getAttribute('src'))
      const card = cards.find(row => row.prompt === prompt && (!row.flag || flagPath === '/flags/' + row.flag + '.svg'))
      assert.ok(card, 'Rendered question missing from the configured deck')
      assert.ok(!seen.has(card), 'Repeated card: ' + prompt)
      seen.add(card)
      const country = await verifyQuestion(page, { ...card, options }, pack)
      const correct = options.indexOf(card.options[card.correct])
      assert.ok(correct >= 0)
      if (country) assert.equal(options[correct], country)
      if (pack === 'flags' && round === 1) await capture(page, 'mobile-flag')
      await page.getByTestId('answer').nth(round === 5 ? (correct + 1) % 4 : correct).click()
      assert.ok(card.reference)
      if (round !== 5) {
        const result = await page.getByText(/Correct! \+\d+/).first().innerText()
        const points = Number(result.match(/\+(\d+)/)?.[1])
        assert(points >= 100 && points <= 200)
        soloScore += points
      }
      await reveal(page, correct, card.reference, soloScore)
      await page.getByTestId('next').click()
    }
    assert.match(await page.getByTestId('finished').innerText(), /4 out of 5/)
    scores[pack] = Number(await page.getByTestId('score').innerText())
    await page.getByRole('button', { name: 'Leave quiz' }).click()
  }
  return scores
}

// Record all frames so hidden fields are checked during selection and reconnect as well.
function observe(page: Page) {
  const states: State[] = []
  page.on('websocket', socket => {
    if (!new URL(socket.url()).pathname.startsWith('/ws/')) return
    socket.on('framereceived', ({ payload }) => {
      const message: ServerMessage = JSON.parse(payload.toString())
      if (message.type === 'state') states.push(message.state)
      else if (message.error) errors.push(message.error)
    })
  })
  let cursor = 0
  async function next(phase: State['phase'], round: number, matches = (_: State) => true) {
    const end = Date.now() + 12_000
    while (Date.now() < end) {
      while (cursor < states.length) {
        const state = states[cursor++]
        if (state.phase === phase && state.round === round && matches(state)) return state
      }
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    throw new Error(`Missing ${phase} round ${round}. Last phase: ${states.at(-1)?.phase}. ${errors.join(', ')}`)
  }
  return { next, states }
}

async function enter(page: Page, name: string, code?: string) {
  await page.getByTestId(code ? 'join' : 'create').click()
  await page.getByTestId('name').fill(name)
  if (code) await page.getByTestId('code').fill(code)
  await page.getByTestId('submit').click()
}

async function multiplayer(host: Page, guest: Page) {
  const a = observe(host)
  const b = observe(guest)
  await enter(host, 'Ada')
  await enter(guest, 'Tobi', (await host.getByTestId('room-code').innerText()).trim())
  await host.getByTestId('leaderboard').getByText('Tobi', { exact: false }).first().waitFor()
  const originalSize = host.viewportSize()!
  await host.setViewportSize({ width: 390, height: 844 })
  await setup(host, 'flags', true)
  await guest.getByTestId('room-settings').filter({ hasText: /flags/i }).waitFor()
  await host.setViewportSize(originalSize)
  assert.equal(await guest.getByTestId('custom-live').count(), 0)
  assert.equal(await guest.getByTestId('start').count(), 0)
  await host.getByTestId('start').click()

  let total = 0
  const flags = new Set<string>()
  for (let round = 1; round <= 5; round++) {
    const [h, g] = await Promise.all([a.next('question', round), b.next('question', round)])
    assert.equal(h.settings?.edition, 'geo')
    assert.equal(h.settings.pack, 'flags')
    assert.deepEqual(h.settings, g.settings)
    assert.equal(h.total, 5)
    assert.ok(h.question?.flag)
    assert.ok(!flags.has(h.question.flag), 'Repeated flag: ' + h.question.flag)
    flags.add(h.question.flag)
    assert.deepEqual(h.question, g.question)
    assert.equal(h.roundId, g.roundId)
    assert.equal(h.deadline, g.deadline)
    assert.equal(h.choice, null)
    assert.equal(g.choice, null)
    const [country] = await Promise.all([verifyQuestion(host, h.question, 'flags'), verifyQuestion(guest, h.question, 'flags')])
    assert.ok(country)
    const correct = h.question.options.indexOf(country)
    assert.ok(correct >= 0)
    const wrong = (correct + 1) % 4
    await guest.getByTestId('answer').nth(wrong).click()
    const locked = await b.next('question', round, state => state.choice === wrong)
    assert.equal(locked.players.find(player => player.id === g.me)?.answered, true)
    if (round === 1) {
      await guest.reload()
      const restored = await b.next('question', round)
      assert.equal(restored.me, g.me)
      assert.equal(restored.roundId, g.roundId)
      assert.equal(restored.deadline, g.deadline)
      assert.equal(restored.choice, wrong)
      assert.equal(restored.players.length, 2)
      await verifyQuestion(guest, h.question, 'flags')
      assert.equal(await guest.locator('[data-testid="answer"]:disabled').count(), 4)
      await host.getByTestId('alone').waitFor({ state: 'hidden' })
      await capture(host, 'live-flag')
    }
    const waiting = await a.next('question', round, state => state.players.some(player => player.id === g.me && player.answered))
    assert.equal(waiting.choice, null)
    assert.equal(waiting.players.find(player => player.id === h.me)?.score, total)
    await host.getByTestId('answer').nth(correct).click()
    const [hr, gr] = await Promise.all([a.next('reveal', round), b.next('reveal', round)])
    assert.deepEqual(hr.players, gr.players)
    assert.ok(hr.reference)
    for (const state of [hr, gr]) {
      assert.equal(state.correct, correct)
      assert.equal(state.reference, hr.reference)
      assert.ok(state.explanation)
    }
    assert(hr.points && hr.points > 100 && hr.points <= 200)
    total += hr.points
    await Promise.all([reveal(host, correct, hr.reference, total), reveal(guest, correct, hr.reference, 0)])
    if (round === 1) await capture(host, 'live-reveal')
  }

  for (const page of [host, guest]) assert.match(await page.getByTestId('finished').innerText(), /Ada wins/)
  for (const state of [...a.states, ...b.states]) {
    if (state.phase === 'reveal') continue
    const { review, ...rest } = state
    if (state.phase === 'finished') {
      assert.equal(review?.length, state.total)
      assert.ok(review?.every(item => item.answer && item.explanation && item.reference?.startsWith('https://')))
    } else assert.equal(review, undefined)
    assert.doesNotMatch(JSON.stringify(rest), /"(correct|explanation|reference|answer|cards|wrong)":/)
    assert.ok(state.players.every(player => !('choice' in player)))
  }
  const hostScore = Number(await host.getByTestId('score').innerText())
  const guestScore = Number(await guest.getByTestId('score').innerText())
  assert.equal(hostScore, total)
  assert.equal(guestScore, 0)
  return { hostScore, guestScore, reconnect: true }
}

const browser = await chromium.launch({ headless: true, channel: process.env.DEMO_CHROME_CHANNEL })
try {
  await mkdir(output, { recursive: true })
  const mobile = await browser.newPage({ ...devices['Pixel 7'], reducedMotion: 'reduce' })
  const desktop = { viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' as const }
  const host = await browser.newPage(desktop)
  const guest = await browser.newPage(desktop)
  await Promise.all([mobile, host, guest].map(async page => {
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url)
    await page.getByTestId('custom-solo').waitFor()
  }))
  const mobileScores = await solo(mobile)
  const live = await multiplayer(host, guest)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ ok: true, mobileScores, live, output }))
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.stack : String(error), errors }))
  process.exitCode = 1
} finally {
  await browser.close()
}
