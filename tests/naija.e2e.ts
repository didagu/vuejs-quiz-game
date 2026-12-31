import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, devices, type Page } from 'playwright'
import type { State, ServerMessage } from '../shared/protocol.ts'
import { promptKey } from '../shared/sample.ts'
import { questions } from './naija-source.ts'
import { ngPacks } from '../shared/settings.ts'
import { closeSetupSheet, openSetupSheet, verifyMobileRules } from './setup-sheets.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const output = 'evidence/naija'
const viewport = { width: 1440, height: 1000 }
const errors: string[] = []
// The music pack spans the whole category, including releases in the '90s pack.
const music = new Map(questions.filter(row => row.category === 'music').map(row => [row.prompt, row]))

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflows')
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true, animations: 'disabled' })
}

async function configure(page: Page, live: boolean) {
  await page.getByTestId(live ? 'custom-live' : 'custom-solo').click()
  const mobile = await page.evaluate(() => matchMedia('(max-width: 850px)').matches)
  const categorySheet = mobile ? await openSetupSheet(page, 'categories') : undefined
  await (categorySheet ?? page).getByTestId('category-science').click()
  if (categorySheet) await closeSetupSheet(categorySheet)

  await page.getByTestId('edition-ng').click()
  assert.equal(await page.getByTestId('topic-search').count(), 0)
  if (mobile) assert.equal(await page.getByTestId('setup-topics').count(), 0)
  const anyCategory = mobile ? await openSetupSheet(page, 'categories') : undefined
  assert.equal(await (anyCategory ?? page).getByTestId('category-any').getAttribute('aria-pressed'), 'true')
  if (anyCategory) await closeSetupSheet(anyCategory)
  const generalPack = mobile ? await openSetupSheet(page, 'packs') : undefined
  await (generalPack ?? page).getByTestId('pack-general').click()
  if (generalPack) await closeSetupSheet(generalPack)

  await page.getByTestId('edition-global').click()
  const topics = mobile ? await openSetupSheet(page, 'topics') : undefined
  await (topics ?? page).getByTestId('topic-search').waitFor()
  assert.equal(await page.getByTestId('pack-general').count(), 0)
  if (topics) await closeSetupSheet(topics)
  await page.getByTestId('edition-ng').click()
  const resetPacks = mobile ? await openSetupSheet(page, 'packs') : undefined
  assert.equal(await (resetPacks ?? page).getByTestId('pack-general').getAttribute('aria-pressed'), 'false')
  if (resetPacks) await closeSetupSheet(resetPacks)

  const screenCategory = mobile ? await openSetupSheet(page, 'categories') : undefined
  await (screenCategory ?? page).getByTestId('category-screen').click()
  if (screenCategory) await closeSetupSheet(screenCategory)
  const musicPack = mobile ? await openSetupSheet(page, 'packs') : undefined
  await (musicPack ?? page).getByTestId('pack-music').click()
  if (musicPack) await closeSetupSheet(musicPack)
  const resetCategories = mobile ? await openSetupSheet(page, 'categories') : undefined
  assert.equal(await (resetCategories ?? page).getByTestId('category-screen').getAttribute('aria-pressed'), 'false')
  if (resetCategories) await closeSetupSheet(resetCategories)

  if (mobile) await capture(page, 'mobile-setup')
  const rules = mobile ? await openSetupSheet(page, 'rules') : undefined
  const seconds = live ? 30 : 0
  await (rules ?? page).getByTestId('count-5').click()
  await (rules ?? page).getByTestId('seconds-' + seconds).click()
  if (rules) {
    await closeSetupSheet(rules)
    const reopenedRules = await verifyMobileRules(page, seconds)
    await capture(page, 'mobile-rules')
    await closeSetupSheet(reopenedRules)
  } else {
    await capture(page, 'host-setup')
  }
  await page.getByTestId('setup-submit').click()
}

async function question(page: Page, seen: Set<string>, expected?: State['question']) {
  const prompt = page.getByTestId('prompt')
  if (expected) await prompt.filter({ hasText: expected.prompt }).waitFor()
  const text = (await prompt.textContent())!.trim()
  const row = music.get(text)
  assert.ok(row, 'Expected a Naija music question: ' + text)
  const key = promptKey(text)
  assert.ok(!seen.has(key), 'Repeated question: ' + text)
  seen.add(key)
  const options = await page.getByTestId('answer').locator('span').allTextContents()
  assert.equal(new Set(options).size, 4)
  assert.equal(options.length, 4)
  if (expected) assert.deepEqual(options, expected.options)
  assert.equal(await page.locator('.credit a').count(), 0)
  const correct = options.indexOf(row.answer)
  assert.ok(correct >= 0)
  return { correct, wrong: (correct + 1) % 4, reference: row.source }
}

async function reveal(page: Page, card: Awaited<ReturnType<typeof question>>, score: number) {
  const link = page.getByRole('link', { name: 'View question source' })
  await link.waitFor()
  assert.equal(await link.getAttribute('href'), card.reference)
  assert.equal(await page.locator('[data-testid="answer"]:disabled').count(), 4)
  assert.match(await page.getByTestId('answer').nth(card.correct).getAttribute('class') ?? '', /\bmint\b/)
  assert.equal(Number(await page.getByTestId('score').innerText()), score)
}

async function soloQuiz(page: Page) {
  await configure(page, false)
  const seen = new Set<string>()
  const scores: number[] = []
  for (let match = 0; match < 2; match++) {
    if (match) await page.getByTestId('restart').click()
    let soloScore = 0
    for (let round = 1; round <= 5; round++) {
      const card = await question(page, seen)
      if (!match && round === 1) await capture(page, 'mobile-gameplay')
      await page.getByTestId('answer').nth(round === 5 ? card.wrong : card.correct).click()
      if (round !== 5) {
        const result = await page.getByText(/Correct! \+\d+/).first().innerText()
        const points = Number(result.match(/\+(\d+)/)?.[1])
        assert(points >= 100 && points <= 200)
        soloScore += points
      }
      await reveal(page, card, soloScore)
      await page.getByTestId('next').click()
    }
    assert.match(await page.getByTestId('finished').innerText(), /4 out of 5/)
    scores.push(Number(await page.getByTestId('score').innerText()))
  }
  assert(scores.every(score => score >= 400 && score <= 800))
  return { uniqueQuestions: seen.size, scores }
}

// Keep every frame, including updates while a player is locked or reconnecting.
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
  async function next(phase: State['phase'], round: number, test = (_: State) => true) {
    const end = Date.now() + 12_000
    while (Date.now() < end) {
      while (cursor < states.length) {
        const state = states[cursor++]
        if (state.phase === phase && state.round === round && test(state)) return state
      }
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    throw new Error(`Missing ${phase} round ${round}. Last phase: ${states.at(-1)?.phase}. ${errors.join(', ')}`)
  }
  return { next, states }
}

async function guestControls(guest: Page) {
  await guest.getByTestId('room-settings').filter({ hasText: ngPacks.music }).waitFor()
  assert.equal(await guest.getByTestId('custom-live').count(), 0)
  assert.equal(await guest.getByTestId('start').count(), 0)
}

async function multiplayer(host: Page, guest: Page) {
  const a = observe(host)
  const b = observe(guest)
  await host.getByTestId('create').click()
  await host.getByTestId('name').fill('Ada')
  await host.getByTestId('submit').click()
  const code = await host.getByTestId('room-code').innerText()
  await guest.getByTestId('join').click()
  await guest.getByTestId('name').fill('Tobi')
  await guest.getByTestId('code').fill(code.trim())
  await guest.getByTestId('submit').click()
  await host.getByTestId('leaderboard').getByText('Tobi', { exact: false }).first().waitFor()
  await configure(host, true)
  await guestControls(guest)
  const seen = new Set<string>()
  const guestSeen = new Set<string>()
  const hostScores: number[] = []
  const guestScores: number[] = []
  for (let match = 0; match < 2; match++) {
    let total = 0
    await host.getByTestId('start').click()
    if (match) await Promise.all([host, guest].map(page => page.getByTestId('rematch').waitFor()))
    for (let round = 1; round <= 5; round++) {
      const [h, g] = await Promise.all([a.next('question', round), b.next('question', round)])
      assert.equal(h.settings?.edition, 'ng')
      assert.equal(h.settings.pack, 'music')
      assert.deepEqual(h.settings, g.settings)
      assert.equal(h.total, 5)
      assert.equal(h.question?.source, 'naija')
      assert.deepEqual(h.question, g.question)
      assert.equal(h.roundId, g.roundId)
      assert.equal(h.deadline, g.deadline)
      assert.equal(h.choice, null)
      assert.equal(g.choice, null)
      const card = await question(host, seen, h.question)
      assert.deepEqual(await question(guest, guestSeen, g.question), card)
      await guest.getByTestId('answer').nth(card.wrong).click()
      const locked = await b.next('question', round, state => state.choice === card.wrong)
      assert.equal(locked.players.find(p => p.id === g.me)?.answered, true)
      if (!match && round === 1) {
        await guest.reload()
        const restored = await b.next('question', round)
        assert.equal(restored.me, g.me)
        assert.equal(restored.roundId, g.roundId)
        assert.equal(restored.deadline, g.deadline)
        assert.equal(restored.choice, card.wrong)
        assert.equal(restored.players.length, 2)
        await guest.getByTestId('answer').nth(3).waitFor()
        assert.equal(await guest.locator('[data-testid="answer"]:disabled').count(), 4)
        await host.getByTestId('alone').waitFor({ state: 'hidden' })
        await capture(host, 'gameplay')
      }
      const waiting = await a.next('question', round, s => s.players.some(p => p.id === g.me && p.answered))
      assert.equal(waiting.choice, null)
      assert.equal(waiting.players.find(p => p.id === h.me)?.score, total)
      await host.getByTestId('answer').nth(card.correct).click()
      const [hr, gr] = await Promise.all([a.next('reveal', round), b.next('reveal', round)])
      assert.deepEqual(hr.players, gr.players)
      for (const state of [hr, gr]) {
        assert.equal(state.correct, card.correct)
        assert.equal(state.reference, card.reference)
        assert.ok(state.explanation)
      }
      assert(hr.points && hr.points > 100 && hr.points <= 200)
      total += hr.points
      await Promise.all([reveal(host, card, total), reveal(guest, card, 0)])
    }
    for (const page of [host, guest]) assert.match(await page.getByTestId('finished').innerText(), /Ada wins/)
    await guestControls(guest)
    await guest.getByText('Waiting for the host to start a rematch').waitFor()
    await guest.locator('summary').click()
    assert.equal(await guest.locator('article a').count(), 5)
    hostScores.push(Number(await host.getByTestId('score').innerText()))
    guestScores.push(Number(await guest.getByTestId('score').innerText()))
  }
  assert(hostScores.every(score => score > 500 && score <= 1000))
  assert.deepEqual(guestScores, [0, 0])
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
  return { uniqueQuestions: seen.size, hostScores, guestScores, reconnect: true }
}

const browser = await chromium.launch({ headless: true, channel: process.env.DEMO_CHROME_CHANNEL })
try {
  await mkdir(output, { recursive: true })
  const solo = await browser.newPage({ ...devices['Pixel 7'], reducedMotion: 'reduce' })
  const host = await browser.newPage({ viewport, reducedMotion: 'reduce' })
  const guest = await browser.newPage({ viewport, reducedMotion: 'reduce' })
  await Promise.all([host, guest, solo].map(async page => {
    page.setDefaultTimeout(10_000)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(url)
    await page.getByTestId('custom-solo').waitFor()
  }))
  await capture(host, 'home')
  const mobile = await soloQuiz(solo)
  const live = await multiplayer(host, guest)
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ ok: true, mobile, live, output }))
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.stack : String(error), errors }))
  process.exitCode = 1
} finally {
  await browser.close()
}
