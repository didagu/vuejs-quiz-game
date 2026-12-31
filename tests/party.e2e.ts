import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import { unstable_dev } from 'wrangler'

// npm run build && npm run test:party. Set DEMO_URL to exercise a deployed build.
const worker = process.env.DEMO_URL ? undefined : await unstable_dev('server/index.ts', {
  local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL: 'off' },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})
const url = process.env.DEMO_URL || `http://${worker!.address}:${worker!.port}`
const browser = await chromium.launch({ channel: process.env.DEMO_CHROME_CHANNEL })
const errors: string[] = []
const evidence = 'evidence/party'
const phase = (page: Page, name: string) => page.locator(`main[data-phase="${name}"]`).waitFor()
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function device(width = 390, height = 844) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  return page
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true, animations: 'disabled' })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(overflow <= 1, `${name} overflows by ${overflow}px`)
}

async function checkReplayButton(page: Page) {
  const ready = page.getByTestId('ready')
  for (const pressed of [false, true]) {
    if (pressed) await ready.click()
    await ready.and(page.locator(`[aria-pressed="${pressed}"]`)).waitFor()
    const offset = await ready.evaluate(button => {
      const panel = button.closest('section.panel')!.getBoundingClientRect()
      const rect = button.getBoundingClientRect()
      return (rect.left + rect.right - panel.left - panel.right) / 2
    })
    assert(Math.abs(offset) <= 1, `Replay button off center by ${offset}px at ${page.viewportSize()?.width}px`)
  }
}

async function choose(page: Page, name: string) {
  const option = button(page, name)
  await option.click()
  await option.and(page.locator('[aria-pressed=true]')).waitFor()
}

try {
  await mkdir(evidence, { recursive: true })
  const tv = await device(1440, 900)
  await tv.goto(url)
  await tv.getByTestId('create').click()
  await tv.getByTestId('name').fill('Big screen')
  await tv.getByTestId('spectator').check()
  await tv.getByTestId('submit').click()
  const code = await tv.getByTestId('room-code').innerText()
  async function join(page: Page, name: string) {
    await page.goto(new URL('/?room=' + code, url).href)
    assert.equal(await page.getByTestId('code').inputValue(), code)
    await page.getByTestId('name').fill(name)
    await page.getByTestId('submit').click()
  }
  const [a, b, c, d] = await Promise.all([device(360, 640), device(1280, 800), device(), device()])
  await join(a, 'Ada')
  await tv.getByText('2/12 online').waitFor()
  assert(await tv.getByTestId('start').isDisabled(), 'TV cannot fill a playing seat')
  await join(b, 'Bola')
  await tv.getByTestId('custom-live').click()
  await tv.getByTestId('edition-ng').click()
  await tv.getByTestId('seconds-30').click()
  await tv.getByTestId('setup-submit').click()
  await a.getByTestId('room-settings').filter({ hasText: /Naija.*30s/ }).waitFor()
  const settings = await a.getByTestId('room-settings').innerText()
  await tv.getByTestId('party').click()
  await choose(tv, 'Together')
  await choose(tv, '90%')
  await choose(tv, 'Teams')
  await choose(tv, '8s')
  await capture(tv, 'desktop-party-settings')
  await button(tv, 'Done').click()
  await a.getByTestId('party').click()
  await choose(a, '🐢')
  await capture(a, 'mobile-seat')
  await button(a, 'Done').click()
  await a.getByTestId('ready').click()
  await tv.getByText('1 ready', { exact: true }).waitFor()
  const board = tv.getByTestId('leaderboard')
  const people = board.locator('li')
  await people.filter({ hasText: /🐢.*Ada.*Blue.*Ready/ }).waitFor()
  await people.filter({ hasText: /Bola.*Gold/ }).waitFor()
  await capture(a, 'mobile-lobby')
  await capture(tv, 'desktop-lobby')
  await tv.getByTestId('start').click()
  await phase(tv, 'question')
  assert(await tv.getByTestId('answer').first().isDisabled())
  await join(c, 'Chi')
  await tv.getByText('0 / 3 locked in').waitFor()
  await capture(tv, 'tv-question')
  await capture(a, 'mobile-question')

  const players = [a, b, c, d]
  let blue = 0, gold = 0
  for (let round = 1; round <= 5; round++) {
    const active = players.slice(0, round === 1 ? 3 : 4)
    await Promise.all(active.map(player => phase(player, 'question')))
    await a.getByTestId('answer').first().click()
    await tv.getByText(`1 / ${active.length} locked in`).waitFor()
    await Promise.all(active.slice(1).map((player, index) => player.getByTestId('answer').nth(index + 1).click()))
    await button(tv, 'Pause').click()
    await a.getByText('Paused by host').waitFor()
    const answers = tv.getByTestId('answer')
    const votes = await answers.locator('.votes').allTextContents()
    assert.deepEqual(votes, ['1', '1', '1', round === 1 ? '0' : '1'])
    const correct = await answers.evaluateAll(nodes => nodes.findIndex(el => el.classList.contains('mint')))
    assert(correct >= 0)
    if (correct < active.length) {
      const result = await active[correct].getByText(/Correct! \+\d+/).first().innerText()
      const points = Number(result.match(/\+(\d+)/)?.[1])
      assert(points > 100 && points <= 200)
      if (correct % 2) gold += points
      else blue += points
    }
    await tv.getByText(`🔵 ${blue} · 🟡 ${gold}`).waitFor()
    if (round === 1) {
      await join(d, 'Dami')
      await phase(d, 'reveal')
      await people.filter({ hasText: /Dami.*Watching/ }).waitFor()
      await button(a, '🔥').click()
      await tv.locator('.reactions button').filter({ hasText: '🔥' }).locator('small').getByText('1').waitFor()
      await capture(a, 'mobile-reveal')
      await capture(tv, 'tv-paused')
      await d.reload()
      await d.getByText('Paused by host').waitFor()
    }
    await button(tv, 'Continue').click()
  }
  await phase(tv, 'finished')
  await phase(a, 'finished')
  await checkReplayButton(a)
  const podium = board.locator('ol')
  const frozen = await podium.innerText()
  assert.equal(await people.count(), 4)
  assert(!frozen.includes('Big screen'))
  await board.getByText('Longest streak').waitFor()
  const title = blue === gold ? 'Shared victory!' : `Team ${blue > gold ? 'Blue' : 'Gold'} wins!`
  assert.equal(await tv.getByTestId('finished').locator('h1').innerText(), title)
  await d.locator('summary').filter({ hasText: 'Review answers' }).click()
  await d.getByText('Sat out', { exact: true }).waitFor()
  await capture(d, 'mobile-review')
  await capture(tv, 'desktop-awards')
  await button(b, 'Leave room').click()
  await board.getByText(/Next game/).filter({ hasNotText: 'Bola' }).waitFor()
  assert.equal(await podium.innerText(), frozen)
  await join(b, 'Emeka')
  await b.getByText('You’re in for the next game.').waitFor()
  await checkReplayButton(b)
  await board.getByText(/Next game.*Emeka ✓/).waitFor()
  assert.equal(await podium.innerText(), frozen)
  await capture(b, 'finished-join')
  await tv.getByTestId('reopen').click()
  await phase(a, 'lobby')
  assert.deepEqual(errors, [])
  assert.equal(await a.getByTestId('room-code').innerText(), code)
  assert.equal(await a.getByTestId('room-settings').innerText(), settings)
  assert.equal(await b.getByTestId('ready').getAttribute('aria-pressed'), 'false')
  await tv.getByTestId('party').click()
  assert.equal(await button(tv, 'Teams').getAttribute('aria-pressed'), 'true')
  assert.equal(await button(tv, '8s').getAttribute('aria-pressed'), 'true')
  await button(tv, 'Done').click()
  await tv.locator('#lobby-start').getByTestId('start').waitFor()
  const icons = await board.locator('.avatar').allTextContents()
  assert.equal(new Set(icons).size, 5, 'A replacement player gets an unused default avatar')
  await capture(tv, 'reopened-lobby')
  await button(tv, 'Manage Emeka').click()
  await button(tv, 'Remove').click()
  await b.getByText('The host removed you from this room.').waitFor()
  await tv.getByText('4/12 online').waitFor()
  await button(tv, 'Manage Ada').click()
  await capture(tv, 'desktop-manage')
  await button(tv, 'Make host').click()
  await a.getByTestId('start').waitFor()
  await tv.getByTestId('start').waitFor({ state: 'detached' })
  await button(a, 'Manage Big screen').click()
  await capture(a, 'mobile-manage')
  await button(a, 'Make host').click()
  await tv.getByTestId('start').click()
  await phase(tv, 'question')
  await phase(a, 'question')
  assert.equal(await a.getByTestId('score').innerText(), '0')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ passed: true, rounds: 5, blue, gold, title, evidence }))
} catch (error) {
  console.error(errors)
  for (const [index, context] of browser.contexts().entries()) {
    const page = context.pages()[0]
    console.error(index, (await page.locator('body').innerText()).slice(0, 350))
  }
  throw error
} finally {
  await browser.close()
  await worker?.stop()
}
