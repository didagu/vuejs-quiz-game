import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchCards, parseCards } from '../server/provider.ts'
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
