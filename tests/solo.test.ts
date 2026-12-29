import assert from 'node:assert/strict'
import test from 'node:test'
import { deck } from '../shared/questions.ts'
import { Solo, useSolo } from '../src/solo.ts'

test('the deck samples distinct questions and preserves each answer when shuffled', () => {
  const cards = deck(24)
  assert.equal(cards.length, 24)
  assert.equal(new Set(cards.map(card => card.prompt)).size, cards.length)
  for (const card of cards) {
    assert.equal(new Set(card.options).size, 4)
    assert.ok(card.options[card.correct])
  }
  const space = cards.find(card => card.category === 'Space')
  assert.ok(space)
  assert.equal(space.options[space.correct], 'Venus')
})

test('solo ignores invalid choices, prevents duplicate scoring and resets each round', () => {
  const quiz = new Solo()
  const original = deck(24).find(card => card.prompt === quiz.state.question?.prompt)!
  const answer = quiz.state.question!.options.indexOf(original.options[original.correct])

  quiz.next()
  for (const invalid of [-1, 4, 0.5, NaN]) quiz.answer(invalid)
  assert.equal(quiz.state.round, 1)
  assert.equal(quiz.state.choice, null)
  assert.equal(quiz.state.correct, undefined)

  quiz.answer(answer)
  quiz.answer((answer + 1) % 4)
  assert.equal(quiz.state.phase, 'reveal')
  assert.equal(quiz.state.choice, answer)
  assert.equal(quiz.state.correct, answer)
  assert.equal(quiz.state.players[0].score, 100)

  quiz.next()
  assert.equal(quiz.state.round, 2)
  assert.equal(quiz.state.phase, 'question')
  assert.equal(quiz.state.choice, null)
  assert.equal(quiz.state.correct, undefined)
  assert.equal(quiz.state.players[0].answered, false)
})

test('solo finishes only after the tenth reveal and preserves the final score', () => {
  const quiz = new Solo()
  const cards = deck(24)
  for (let round = 1; round <= 10; round += 1) {
    const question = quiz.state.question!
    const card = cards.find(item => item.prompt === question.prompt)!
    const answer = question.options.indexOf(card.options[card.correct])
    quiz.answer(round % 2 === 0 ? answer : (answer + 1) % 4)
    assert.equal(quiz.state.phase, 'reveal')
    quiz.next()
  }

  quiz.answer(0)
  quiz.next()
  assert.equal(quiz.state.phase, 'finished')
  assert.equal(quiz.state.round, 10)
  assert.equal(quiz.state.players[0].score, 500)
})

test('timed solo reveals at the deadline and starts a fresh clock on Next', () => {
  let now = 100
  const quiz = new Solo(true, () => now)
  assert.equal(quiz.state.duration, 15_000)
  assert.equal(quiz.state.deadline, 15_100)

  now = 15_099
  quiz.expire()
  assert.equal(quiz.state.phase, 'question')

  now = 15_100
  quiz.expire()
  assert.equal(quiz.state.phase, 'reveal')
  assert.equal(quiz.state.choice, null)
  assert.ok(quiz.state.explanation)
  assert.equal(quiz.state.players[0].score, 0)
  quiz.answer(quiz.state.correct!)
  assert.equal(quiz.state.players[0].score, 0)

  now = 35_100
  quiz.expire()
  assert.equal(quiz.state.round, 1)
  quiz.next()
  assert.equal(quiz.state.round, 2)
  assert.equal(quiz.state.phase, 'question')
  assert.equal(quiz.state.deadline, 50_100)
})

test('timed solo rejects a correct answer at the deadline before the UI ticks', () => {
  let now = 0
  const quiz = new Solo(true, () => now)
  const question = quiz.state.question!
  const card = deck(24).find(candidate => candidate.prompt === question.prompt)!
  const answer = question.options.indexOf(card.options[card.correct])

  now = quiz.state.deadline
  quiz.answer(answer)
  assert.equal(quiz.state.phase, 'reveal')
  assert.equal(quiz.state.choice, null)
  assert.equal(quiz.state.correct, answer)
  assert.equal(quiz.state.players[0].score, 0)
})

const trivia = Array.from({ length: 20 }, (_, index) => ({
  category: 'Test', prompt: `API question ${index}`, options: ['A', 'B', 'C', 'D'],
  correct: 2, explanation: 'C is correct.', source: 'trivia',
}))

test('solo uses API questions, shuffles answers safely and avoids repeats on replay', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(trivia))
  const { solo, startSolo } = useSolo()
  const prompts = new Set<string>()
  for (let game = 0; game < 2; game++) {
    await startSolo(false)
    const quiz = solo.value!
    assert.equal(quiz.state.total, 10)
    for (let i = 0; i < 10; i++) {
      const question = quiz.state.question!
      assert.equal(question.source, 'trivia')
      assert.equal(quiz.state.correct, undefined)
      prompts.add(question.prompt)
      quiz.answer(question.options.indexOf('C'))
      assert.equal(quiz.state.explanation, 'C is correct.')
      quiz.next()
    }
    assert.equal(quiz.state.players[0].score, 1000)
  }
  assert.equal(request.mock.calls[0].arguments[0], '/api/solo')
  assert.equal(prompts.size, 20)
})

test('solo falls back on network, status, JSON and malformed card failures', async t => {
  const responses = [
    new Response('invalid JSON'), Response.json(trivia, { status: 503 }), Response.json({}),
    Response.json([null, { ...trivia[0], correct: 4 }, { ...trivia[1], options: [1, 2, 3, 4] }]),
  ]
  t.mock.method(globalThis, 'fetch', async () => {
    const response = responses.pop()
    if (!response) throw new Error('Offline')
    return response
  })
  const { solo, startSolo } = useSolo()
  const local = new Set(deck(24).map(card => card.prompt))
  for (let game = 0; game < 5; game++) {
    await startSolo(true)
    const quiz = solo.value!
    assert.equal(quiz.state.duration, 15_000)
    for (let i = 0; i < 10; i++) {
      assert.ok(local.has(quiz.state.question!.prompt))
      quiz.answer(0)
      quiz.next()
    }
    assert.equal(quiz.state.phase, 'finished')
  }
})

test('slow solo requests time out into a local game', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: RequestInit) =>
    new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason))))
  const { solo, startSolo } = useSolo()
  const loading = startSolo(true)
  t.mock.timers.tick(3000)
  await loading
  assert.equal(solo.value?.state.total, 10)
  assert.equal(solo.value?.state.question?.source, undefined)
})

test('a late response cannot override a new solo game after leaving', async t => {
  let complete!: (response: Response) => void
  const late = new Promise<Response>(resolve => { complete = resolve })
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json([]))
  request.mock.mockImplementationOnce(() => late)
  const { solo, startSolo, cancelSolo } = useSolo()
  const loading = startSolo(true)
  await startSolo(true)
  assert.equal(request.mock.callCount(), 1)
  cancelSolo()
  await startSolo(false)
  const current = solo.value
  assert.ok(current)
  complete(Response.json(trivia))
  await loading
  assert.equal(solo.value, current)
})

test('a partial response fills the remaining rounds locally', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([trivia[0], trivia[0], null]))
  const { solo, startSolo } = useSolo()
  await startSolo(false)
  const quiz = solo.value!
  const prompts = new Set<string>()
  let sourced = 0
  for (let i = 0; i < 10; i++) {
    const question = quiz.state.question!
    if (question.source === 'trivia') sourced++
    prompts.add(question.prompt)
    quiz.answer(0)
    quiz.next()
  }
  assert.equal(sourced, 1)
  assert.equal(prompts.size, 10)
})

test('a custom quiz offers the actual distinct match count and starts the timer only on acceptance', async t => {
  const settings = { count: 20, seconds: 30, categories: ['science'], difficulties: ['easy'], tags: ['science:physics'] }
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json([trivia[0], trivia[1], trivia[0]]))
  const game = useSolo()
  await game.startSolo(false, settings)
  assert.deepEqual(JSON.parse(new URL(String(request.mock.calls[0].arguments[0]), 'https://quiz.test').searchParams.get('settings')!), settings)
  assert.equal(game.solo.value, undefined)
  assert.equal(game.offer.value?.cards.length, 2)
  game.acceptSolo()
  const quiz = game.solo.value as Solo | undefined
  assert.ok(quiz)
  assert.equal(quiz.state.total, 2)
  assert.equal(quiz.state.duration, 30_000)
  for (let i = 0; i < 2; i++) {
    assert.equal(quiz.state.question?.source, 'trivia')
    quiz.answer(quiz.state.question!.options.indexOf('C'))
    quiz.next()
  }
  assert.equal(quiz.state.players[0].score, 200)
  assert.equal(request.mock.callCount(), 1)
})

test('filtered failures never silently fall back and changing filters invalidates a shorter offer', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json([]))
  request.mock.mockImplementationOnce(async () => Response.json(trivia.slice(0, 1)))
  const game = useSolo()
  const settings = { count: 5, seconds: 0, categories: ['history'], difficulties: [], tags: [] }
  await game.startSolo(false, settings)
  game.clearOffer()
  game.acceptSolo()
  assert.equal(game.solo.value, undefined)
  await game.startSolo(false, settings)
  assert.match(game.notice.value, /No matching/)
  assert.equal(game.offer.value, undefined)
  assert.equal(game.solo.value, undefined)
  await game.startSolo(false, { ...settings, categories: [], count: 20 })
  assert.equal((game.solo.value as Solo | undefined)?.state.total, 20)
})
