import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { unstable_dev } from 'wrangler'
import { fetchCards, parseCards, providerUrl } from '../server/provider.ts'
import { mixDeck } from '../shared/sample.ts'

const url = 'https://the-trivia-api.com/v2/questions'
const row = {
  category: 'geography',
  type: 'text_choice',
  difficulty: 'easy',
  question: { text: 'What is the capital of Germany?' },
  correctAnswer: 'Berlin',
  incorrectAnswers: ['Hamburg', 'Bonn', 'Munich'],
  explanation: 'Berlin is the capital of Germany.',
}

test('provider accepts a question without an ID and keeps the correct choice', async () => {
  const cards = await fetchCards(url, async () => Response.json([row]))
  assert.equal(cards.length, 1)
  const [card] = cards
  assert.equal(card.source, 'trivia')
  assert.equal(card.prompt, row.question.text)
  assert.deepEqual([...card.options].sort(), ['Berlin', 'Bonn', 'Hamburg', 'Munich'])
  assert.equal(card.options[card.correct], row.correctAnswer)
})

test('invalid provider rows are skipped individually and duplicate prompts count once', () => {
  assert.deepEqual(parseCards({ error: 'Rate limited' }), [])
  for (const invalid of [
    null, {}, { ...row, question: { text: '  ' } }, { ...row, correctAnswer: 42 },
    { ...row, type: 'image_choice' }, { ...row, category: '' },
    { ...row, incorrectAnswers: [' berlin ', 'Bonn', 'Munich'] },
    { ...row, incorrectAnswers: ['Bonn', 'Munich'] },
    { ...row, incorrectAnswers: ['Bonn', 'Munich', 'Hamburg', 'Dresden'] },
    { ...row, incorrectAnswers: ['Bonn', 'Bonn', 'Munich'] },
    { ...row, incorrectAnswers: ['Berlin', 'Bonn', 'Munich'] },
    { ...row, incorrectAnswers: ['Bonn', 'Munich', ''] },
  ]) {
    assert.deepEqual(parseCards([invalid]), [], JSON.stringify(invalid))
  }
  assert.equal(parseCards([null, row, {}, { ...row, id: 'another-id' }]).length, 1)
})

test('network failures, HTTP errors, invalid JSON and oversized responses yield an empty deck', async () => {
  for (const request of [
    async () => { throw new Error('Offline') },
    async () => Response.json([row], { status: 429 }),
    async () => Response.json([row], { status: 503 }),
    async () => new Response('not JSON'),
    async () => Response.json([{ ...row, padding: 'x'.repeat(256 * 1024) }]),
  ]) {
    assert.deepEqual(await fetchCards(url, request), [])
  }
})

test('a slow provider is aborted and local play can continue', { timeout: 2000 }, async () => {
  let aborted = false
  const request: typeof fetch = (_, init) => new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('No abort signal')), 1000)
    init?.signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      aborted = true
      reject(new Error('Timed out'))
    })
  })
  assert.deepEqual(await fetchCards(url, request, 10), [])
  assert.equal(aborted, true)
})

test('rematches use fresh remote questions first and fresh local cards before repeats', () => {
  const remote = parseCards([row, {
    ...row, question: { text: 'Which city hosts the German Bundestag?' },
  }])
  const local = ['One', 'Two', 'Three'].map((prompt, correct) => ({
    category: 'Numbers', prompt, options: ['1', '2', '3', '4'], correct, explanation: '',
  }))
  const recent: string[] = []
  const first = mixDeck(remote, local, 2, recent)
  assert.equal(first.length, 2)
  assert.equal(new Set(first.map(card => card.prompt)).size, 2)
  for (const card of first) {
    assert.equal(card.source, 'trivia')
    assert.equal(card.options[card.correct], 'Berlin')
  }
  const second = mixDeck(remote, local, 2, recent)
  assert.equal(second.length, 2)
  assert.equal(new Set(second.map(card => card.prompt)).size, 2)
  for (const card of second) {
    const original = local.find(item => item.prompt === card.prompt)
    assert.ok(original)
    assert.equal(card.options[card.correct], original.options[original.correct])
  }
})

test('mixed decks count a reformatted local copy only once, even when short on cards', () => {
  const remote = parseCards([row])
  const local = [{ ...remote[0], prompt: 'WHAT is the capital of Germany', source: undefined }]
  const cards = mixDeck(remote, local, 2, [])
  assert.equal(cards.length, 1)
  assert.equal(cards[0].source, 'trivia')
})

const filters = {
  count: 5, seconds: 15, categories: ['history', 'geography'],
  difficulties: ['medium', 'easy'], tags: ['place:germany', 'place:france'],
}

test('provider URL canonicalizes filters independently of selection order, timer and count', () => {
  const base = url + '?limit=50&types=text_choice'
  assert.equal(providerUrl(base), base)
  const request = new URL(providerUrl(base, filters))
  assert.deepEqual(Object.fromEntries(request.searchParams), {
    limit: '50', types: 'text_choice', categories: 'geography,history',
    difficulties: 'easy,medium', tags: 'place:france,place:germany',
  })
  assert.equal(providerUrl(base, {
    ...filters, tags: [...filters.tags].reverse(), count: 10, seconds: 30,
  }), request.href)
})

test('every active filter group must match, with any selected tag sufficient', async () => {
  const match = { ...row, tags: ['other', 'place:germany'] }
  for (const invalid of [
    row, { ...match, category: 'science' }, { ...match, difficulty: 'hard' },
    { ...match, tags: 'place:germany' }, { ...match, tags: ['place:germany2'] },
  ]) {
    assert.deepEqual(parseCards([invalid], filters), [])
  }
  const cards = await fetchCards(url, async () => Response.json([
    { ...match, category: 'science' }, match,
    { ...match, tags: ['place:france'], question: { text: 'Another prompt?' } },
  ]), 1200, filters)
  assert.deepEqual(cards.map(card => card.prompt), [row.question.text, 'Another prompt?'])
  assert.equal(parseCards([row], { ...filters, tags: [] }).length, 1)
})

test('solo validates settings and serves cached, concurrent and default games within the filtered quota', async t => {
  const requests: URL[] = []
  const waiting = new Set(['music', 'science', 'history', 'film_and_tv', 'general_knowledge'])
  const provider = new EventEmitter()
  const started = once(provider, 'started')
  const release = once(provider, 'release')
  const server = createServer(async (req, res) => {
    const request = new URL(req.url!, 'http://localhost')
    requests.push(request)
    const category = request.searchParams.get('categories')
    if (category && waiting.delete(category)) {
      if (!waiting.size) provider.emit('started')
      await release
    }
    res.end(JSON.stringify(Array.from({ length: 20 }, (_, index) => ({
      ...row,
      category: category && !category.includes(',') ? category : row.category,
      tags: ['place:germany'],
      question: { text: 'City ' + index },
    }))))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  const worker = await unstable_dev('server/index.ts', {
    local: true, port: 0, persist: false, logLevel: 'error',
    vars: { TRIVIA_URL: `http://127.0.0.1:${address.port}/v2/questions` },
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  })
  t.after(() => worker.stop())
  const solo = (settings?: string) => worker.fetch('/api/solo' +
    (settings === undefined ? '' : '?settings=' + encodeURIComponent(settings)))
  assert.equal((await solo('{')).status, 400)
  assert.equal((await solo(JSON.stringify({ ...filters, tags: ['bogus'] }))).status, 400)
  assert.equal(requests.length, 0)

  const cards = await (await solo(JSON.stringify(filters))).json()
  assert(Array.isArray(cards) && cards.length > 0)
  assert.equal(requests[0].searchParams.get('tags'), 'place:france,place:germany')
  const equivalent = { ...filters, count: 10, tags: [...filters.tags].reverse() }
  assert.deepEqual(await (await solo(JSON.stringify(equivalent))).json(), cards)
  assert.equal(requests.length, 1)

  const categorySettings = (category: string) => JSON.stringify({ ...filters, categories: [category] })
  const attempts = [...waiting].map(category => solo(categorySettings(category)))
  attempts.push(solo(JSON.stringify({ ...equivalent, categories: ['music'] })))
  const firstResponse = Promise.race(attempts)
  try {
    assert(Array.isArray(await Promise.race([started, firstResponse])),
      'All five refreshes should start before any of them finishes')
    const cached = solo(JSON.stringify(filters))
    const excess = solo(categorySettings('food_and_drink'))
    const result = await Promise.race([Promise.all([cached, excess]), firstResponse])
    assert(Array.isArray(result), 'Cache hits and over-quota requests should not wait for refreshes')
    assert.deepEqual(await result[0].json(), cards)
    assert.deepEqual(await result[1].json(), [])
    assert.equal(requests.length, 6)
  } finally {
    provider.emit('release')
  }
  const refreshed = await Promise.all(attempts.map(async result => (await result).json()))
  for (const batch of refreshed) assert(Array.isArray(batch) && batch.length > 0)
  assert.deepEqual(refreshed[0], refreshed.at(-1))
  assert.equal(requests.length, 6)
  assert.deepEqual(await (await solo()).json(), cards)
  assert.equal(requests.length, 7)
  assert.equal(requests[6].search, '')
})
