import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, type Page } from 'playwright'
import type { Card } from '../shared/protocol.ts'
import { geoPacks } from '../shared/settings.ts'

const url = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const phase = process.env.LAYOUT_PHASE ?? 'after'
assert.ok(phase === 'before' || phase === 'after', 'LAYOUT_PHASE must be before or after')
const output = `evidence/gameplay-layout/${phase}`
const viewports = [
  { width: 1280, height: 640 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 360, height: 740 },
  { width: 360, height: 640 },
]
const layoutFailures: Error[] = []
const countries = [
  ['ca', 'Canada'], ['br', 'Brazil'], ['jp', 'Japan'], ['ng', 'Nigeria'], ['gb', 'United Kingdom'],
  ['us', 'United States'], ['au', 'Australia'], ['fr', 'France'], ['de', 'Germany'], ['it', 'Italy'],
]
const flags: Card[] = countries.map(([flag, country]) => ({
  flag,
  category: geoPacks.flags,
  prompt: 'Which country does this national flag belong to?',
  options: [country, 'Bosnia and Herzegovina', 'Trinidad and Tobago', 'Antigua and Barbuda'],
  correct: 0,
  explanation: `This is the national flag of ${country}. National flags often tell a story through their shapes and colors, reflecting an important event, a shared ideal, or a natural feature of the country.`,
  source: 'geography',
  reference: 'https://www.cia.gov/the-world-factbook/',
}))
const textCards: Card[] = Array.from({ length: 10 }, (_, index) => ({
  category: 'Science & Natural History',
  prompt: `In a classroom experiment about the way plants respond to their environment, which change would best demonstrate the effect of light on the direction of new growth? (Set ${index + 1})`,
  options: [
    'Shining a lamp from one side of the plant while keeping watering and temperature steady',
    'Moving the plant to a bigger container and watering it more often',
    'Measuring the temperature of the soil before and after watering',
    'Giving all the plants equal light and comparing their leaf color',
  ],
  correct: 0,
  explanation: 'Shoots tend to grow toward a directional light source, a response called phototropism. Keeping watering and temperature steady makes it easier to connect the change in growth direction to the position of the light.',
  source: 'trivia',
}))

async function measure(page: Page) {
  return page.evaluate(() => {
    // Object methods stay self-contained when tsx serializes this callback for the browser.
    const { box } = {
      box(element: Element) {
        const { x, y, width, height, bottom } = element.getBoundingClientRect()
        const clipped = element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1
        return { x, y, width, height, bottom, clipped }
      },
    }

    const prompt = document.querySelector('[data-testid="prompt"]')!
    const answers = [...document.querySelectorAll('[data-testid="answer"]')].map(box)
    const next = document.querySelector('[data-testid="next"]')
    const feedback = document.querySelector('.feedback')!
    return {
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      scrollY: window.scrollY,
      documentHeight: document.documentElement.scrollHeight,
      documentWidth: document.documentElement.scrollWidth,
      panel: box(prompt.closest('.panel')!),
      prompt: box(prompt),
      answers,
      feedback: box(feedback),
      next: next && box(next),
    }
  })
}

type Layout = Awaited<ReturnType<typeof measure>>

function verifyFit(layout: Layout, label: string) {
  const { viewportHeight, viewportWidth } = layout
  assert.equal(layout.scrollY, 0, `${label} scrolled the page`)
  assert.ok(layout.documentHeight <= viewportHeight + 1, `${label} has a vertical scrollbar`)
  assert.ok(layout.documentWidth <= viewportWidth + 1, `${label} has a horizontal scrollbar`)
  for (const item of [layout.prompt, ...layout.answers]) {
    assert.ok(!item.clipped, `${label} truncates the question or an answer`)
  }
  for (const item of [layout.prompt, ...layout.answers, layout.feedback, layout.next]) {
    if (!item) continue
    assert.ok(item.y >= -1 && item.bottom <= viewportHeight + 1, `${label} clips content vertically`)
    assert.ok(item.x >= -1 && item.x + item.width <= viewportWidth + 1, `${label} clips content horizontally`)
  }
}

function verifyStability(question: Layout, reveal: Layout, label: string) {
  const boxes = [question.panel, question.prompt, ...question.answers]
  const revealedBoxes = [reveal.panel, reveal.prompt, ...reveal.answers]
  for (const [index, before] of boxes.entries()) {
    const after = revealedBoxes[index]
    for (const dimension of ['x', 'y', 'width', 'height'] as const) {
      assert.ok(Math.abs(before[dimension] - after[dimension]) <= 1,
        `${label} moved ${index === 0 ? 'the panel' : index === 1 ? 'the prompt' : `answer ${index - 1}`} (${dimension}: ${before[dimension]} → ${after[dimension]})`)
    }
  }
}

function checkLayout(check: () => void) {
  if (phase !== 'after') return
  try {
    check()
  } catch (error) {
    if (!(error instanceof Error)) throw error
    layoutFailures.push(error)
  }
}

async function play(page: Page, cards: Card[], label: string) {
  await page.addInitScript(() => {
    // Keep the deck and answer order identical across viewports and captures.
    let seed = 6827
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
  })
  page.setDefaultTimeout(8_000)
  await page.route('**/api/solo*', route => route.fulfill({ json: cards }))
  await page.goto(url)
  if (cards === flags) {
    await page.getByTestId('custom-solo').click()
    await page.getByTestId('edition-geo').click()
    await page.getByTestId('pack-flags').click()
    await page.getByTestId('setup-submit').click()
  } else {
    await page.getByTestId('settings').click()
    await page.getByTestId('solo-timer').check()
    await page.getByTestId('done').click()
    await page.getByTestId('solo').click()
    await page.getByTestId('countdown').waitFor()
  }

  const prompt = page.getByTestId('prompt')
  const flag = page.getByTestId('question-flag')
  const answer = page.getByTestId('answer')
  const next = page.getByTestId('next')
  const feedback = page.locator('.feedback')
  const more = feedback.getByRole('button', { name: 'Show full explanation' })
  await answer.nth(3).waitFor()
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const outcome of ['correct', 'wrong']) {
    if (cards === flags) await flag.evaluate((image: HTMLImageElement) => image.decode())
    const options = await answer.locator('span').allTextContents()
    const currentFlag = cards === flags ? await flag.getAttribute('src') : null
    const currentPrompt = await prompt.innerText()
    const card = cards.find(item => item.prompt === currentPrompt &&
      (!item.flag || currentFlag === `/flags/${item.flag}.svg`))
    assert.ok(card, `${label} must render a mocked card`)
    const correct = options.indexOf(card.options[card.correct])
    assert.ok(correct >= 0)
    const before = await measure(page)
    if (outcome === 'correct') await page.screenshot({ path: `${output}/${label}-question.png`, fullPage: true })
    checkLayout(() => verifyFit(before, `${label} question`))

    const selected = outcome === 'correct' ? correct : (correct + 1) % options.length
    await answer.nth(selected).click()
    await next.waitFor()
    const result = await feedback.innerText()
    assert.match(result, outcome === 'correct' ? /Correct! \+(1\d\d|200)\b/ : /Not quite!/)
    assert.equal(await page.locator('[data-testid="answer"]:disabled').count(), 4)
    const reveal = await measure(page)
    await page.screenshot({ path: `${output}/${label}-${outcome}.png`, fullPage: true })
    console.log(JSON.stringify({
      label, outcome, questionHeight: before.documentHeight, revealHeight: reveal.documentHeight,
      questionPanelHeight: before.panel.height, revealPanelHeight: reveal.panel.height,
      revealScroll: reveal.scrollY, nextBottom: reveal.next?.bottom,
    }))
    checkLayout(() => verifyFit(reveal, `${label} ${outcome} reveal`))
    checkLayout(() => verifyStability(before, reveal, `${label} ${outcome} reveal`))

    if (await more.isVisible()) {
      await more.click()
      const dialog = page.getByRole('dialog')
      await dialog.getByText(card.explanation, { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    } else {
      assert.ok(result.includes(card.explanation), `${label} must show the explanation`)
    }

    await next.click()
    await next.waitFor({ state: 'hidden' })
    await answer.nth(3).waitFor()
    if (currentFlag) assert.notEqual(await flag.getAttribute('src'), currentFlag)
    else assert.notEqual(await prompt.innerText(), currentPrompt)
    const advancedScroll = await page.evaluate(() => window.scrollY)
    checkLayout(() => assert.equal(advancedScroll, 0, `${label} scrolled on advance`))
  }
}

const browser = await chromium.launch(
  process.env.DEMO_CHROME_CHANNEL ? { channel: process.env.DEMO_CHROME_CHANNEL } : {},
)
try {
  await mkdir(output, { recursive: true })
  for (const viewport of viewports) {
    const mobile = viewport.width < 500
    for (const [kind, cards] of [['text', textCards], ['flag', flags]] as const) {
      const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' })
      try {
        await play(page, cards, `${viewport.width}x${viewport.height}-${kind}`)
      } finally {
        await page.close()
      }
    }
  }
} finally {
  await browser.close()
}

assert.equal(layoutFailures.length, 0, layoutFailures.map(error => error.message).join('\n'))
