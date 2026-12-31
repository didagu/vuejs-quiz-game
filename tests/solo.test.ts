import { effectScope, watch } from 'vue'
import { historyLimit, cardKey } from '../shared/sample.ts'
import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { deck } from '../shared/questions.ts'
import type { QuizEvent } from '../shared/telemetry.ts'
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
  const quiz = new Solo(false, () => 0)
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
  assert.equal(quiz.state.players[0].score, 200)

  quiz.next()
  assert.equal(quiz.state.round, 2)
  assert.equal(quiz.state.phase, 'question')
  assert.equal(quiz.state.choice, null)
  assert.equal(quiz.state.correct, undefined)
  assert.equal(quiz.state.players[0].answered, false)
})

test('solo finishes only after the tenth reveal and preserves the final score', () => {
  const quiz = new Solo(false, () => 0)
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
  assert.equal(quiz.state.players[0].score, 1000)
})

test('timed solo scales bonuses to the chosen duration and awards zero on wrong or missed answers', () => {
  let now = 500
  const cards = deck(3)
  const quiz = new Solo(30, () => now, cards)
  now += 15_000
  quiz.answer(cards[0].correct)
  assert.equal(quiz.state.points, 150)
  quiz.next()
  assert.equal(quiz.state.points, undefined)
  quiz.answer((cards[1].correct + 1) % 4)
  assert.equal(quiz.state.points, 0)
  quiz.next()
  now += 30_000
  quiz.expire()
  assert.equal(quiz.state.points, 0)
  quiz.next()
  assert.equal(quiz.state.players[0].score, 150)
  assert.deepEqual(quiz.state.review?.map(r => [r.status, r.points]), [['correct', 150], ['wrong', 0], ['missed', 0]])
})

test('untimed daily, challenge and retry rounds each get a fresh 15-second bonus window', () => {
  for (const run of [{ kind: 'daily', day: '2026-01-01' }, { kind: 'challenge', target: 2 }, { kind: 'retry' }] as const) {
    let now = 100
    const cards = deck(3)
    const quiz = new Solo(false, () => now, cards, undefined, run)
    for (const [i, delay] of [7500, 15_000, 60_000].entries()) {
      now += delay
      quiz.answer(cards[i].correct)
      assert.equal(quiz.state.points, i === 0 ? 150 : 100)
      quiz.next()
    }
    assert.equal(quiz.state.players[0].score, 350)
    assert.deepEqual(quiz.state.review?.map(r => r.points), [150, 100, 100])
    assert(quiz.state.review?.every(r => r.status === 'correct'))
  }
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

function mockQuestionFetch(
  t: TestContext,
  getQuestions: typeof fetch,
  sendTelemetry: typeof fetch = async () => new Response(null, { status: 204 }),
) {
  const request = t.mock.fn(getQuestions)
  const fetchByRoute: typeof fetch = (url, init) => url === '/api/telemetry'
    ? sendTelemetry(url, init) : request(url, init)
  t.mock.method(globalThis, 'fetch', fetchByRoute)
  return request
}

test('solo uses API questions, shuffles answers safely and avoids repeats on replay', async t => {
  const request = mockQuestionFetch(t, async () => Response.json(trivia))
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
    assert.equal(quiz.state.review?.filter(r => r.status === 'correct').length, 10)
    assert.equal(quiz.state.players[0].score, quiz.state.review?.reduce((sum, r) => sum + r.points!, 0))
  }
  assert.equal(request.mock.calls[0].arguments[0], '/api/solo')
  assert.equal(prompts.size, 20)
})

test('solo falls back on network, status, JSON and malformed card failures', async t => {
  const responses = [
    new Response('invalid JSON'), Response.json(trivia, { status: 503 }), Response.json({}),
    Response.json([null, { ...trivia[0], correct: 4 }, { ...trivia[1], options: [1, 2, 3, 4] }]),
  ]
  mockQuestionFetch(t, async () => {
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
  mockQuestionFetch(t, (_url, { signal } = {}) =>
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
  const request = mockQuestionFetch(t, async () => Response.json([]))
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
  mockQuestionFetch(t, async () => Response.json([trivia[0], trivia[0], null]))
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
  const events: QuizEvent[] = []
  const request = mockQuestionFetch(t, async () => Response.json([trivia[0], trivia[1], trivia[0]]), async (_url, init) => {
    assert.equal(init?.method, 'POST')
    assert.equal(init?.keepalive, true)
    assert.equal(init?.credentials, 'omit')
    events.push(JSON.parse(String(init?.body)))
    return new Response(null, { status: 204 })
  })
  const game = useSolo()
  await game.startSolo(false, settings)
  assert.deepEqual(JSON.parse(new URL(String(request.mock.calls[0].arguments[0]), 'https://quiz.test').searchParams.get('settings')!), settings)
  assert.equal(game.solo.value, undefined)
  assert.equal(game.offer.value?.cards.length, 2)
  assert.equal(events.length, 2)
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
  quiz.next()
  assert.equal(quiz.state.review?.filter(r => r.status === 'correct').length, 2)
  assert.equal(quiz.state.players[0].score, quiz.state.review?.reduce((sum, r) => sum + r.points!, 0))
  assert.equal(request.mock.callCount(), 1)
  const { attemptId } = events[0]
  assert.match(attemptId, /^[a-f\d-]{36}$/i)
  assert.deepEqual(events.map(({ durationMs, ...event }) => {
    if (event.event === 'quiz_start_resolved') assert.ok(Number.isInteger(durationMs) && durationMs! >= 0)
    else assert.equal(durationMs, undefined)
    return event
  }), [
    { event: 'quiz_start_requested', attemptId, mode: 'custom' },
    { event: 'quiz_start_resolved', attemptId, mode: 'custom', outcome: 'shorter_offered', rounds: 2, deckSource: 'provider' },
    { event: 'quiz_finished', attemptId, mode: 'custom', rounds: 2 },
  ])
})

test('filtered failures never silently fall back and changing filters invalidates a shorter offer', async t => {
  const events: QuizEvent[] = []
  const request = mockQuestionFetch(t, async () => Response.json([]), async (_url, init) => {
    events.push(JSON.parse(String(init?.body)))
    return new Response(null, { status: 204 })
  })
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
  request.mock.mockImplementationOnce(async () => { throw new Error('Offline') })
  game.cancelSolo()
  await game.startSolo(false, settings)
  assert.equal(game.solo.value, undefined)
  assert.deepEqual(events.filter(event => event.event === 'quiz_start_resolved').map(event => event.outcome),
    ['shorter_offered', 'no_matches', 'started', 'error'])
})

test('quick solo starts and finishes while telemetry is pending or unavailable', async t => {
  const events: QuizEvent[] = []
  mockQuestionFetch(t, async () => Response.json([]), (_url, init) => {
    const event = JSON.parse(String(init?.body)) as QuizEvent
    events.push(event)
    if (event.event === 'quiz_start_requested') return new Promise(() => {})
    if (event.event === 'quiz_start_resolved') return Promise.reject(new Error('Offline'))
    throw new Error('Fetch unavailable')
  })

  const { solo, startSolo } = useSolo()
  await startSolo(false)
  const quiz = solo.value!
  for (let round = 0; round < 10; round++) {
    quiz.answer(0)
    quiz.next()
  }
  assert.equal(quiz.state.phase, 'finished')
  assert.deepEqual(events.map(event => event.event), ['quiz_start_requested', 'quiz_start_resolved', 'quiz_finished'])
  assert.ok(events.every(event => event.mode === 'quick' && event.attemptId === events[0].attemptId))
  assert.equal(events[1].outcome, 'started')
  assert.equal(events[1].deckSource, 'local')
})

function sharedHistory(t: TestContext, initial: string[] = []) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = {
    ids: initial, denied: false,
    blocked: false,
    getItem() {
      if (store.blocked) throw new Error('Read denied')
      return JSON.stringify(store.ids)
    },
    setItem(_: string, value: string) {
      if (store.denied) throw new Error('Storage full')
      store.ids = JSON.parse(value)
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return store
}

test('stale solo tabs send the latest history and preserve both games after reload', async t => {
  const store = sharedHistory(t)
  const request = mockQuestionFetch(t, async () => Response.json([]))
  const first = useSolo()
  const second = useSolo()
  await first.startSolo(false)
  await second.startSolo(false)
  assert.deepEqual(JSON.parse(String(request.mock.calls[1].arguments[1]?.body)), first.recent)
  assert.equal(new Set(store.ids).size, 20)
  assert.deepEqual(useSolo().recent, second.recent)
})

test('solo availability reacts to storage events only during the setup scope', t => {
  const store = sharedHistory(t)
  const events = new EventTarget()
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events })
  t.after(() => { Reflect.deleteProperty(globalThis, 'window') })
  const scope = effectScope()
  let preview = ''
  scope.run(() => {
    const { recent } = useSolo()
    watch(() => JSON.stringify(recent), value => { preview = value }, { flush: 'sync' })
  })
  store.ids = ['new']
  events.dispatchEvent(Object.assign(new Event('storage'), { key: 'quizbolt.solo.history.v1' }))
  assert.equal(preview, '["new"]')
  scope.stop()
})

const filtered = { count: 5, seconds: 0, categories: ['science'], difficulties: [], tags: [] }
test('accepting a shorter offer keeps intervening plays and evicts only the oldest ids', async t => {
  const store = sharedHistory(t, Array.from({ length: historyLimit }, (_, i) => String(i)))
  mockQuestionFetch(t, async () => Response.json(trivia.slice(0, 1)))
  const game = useSolo()
  await game.startSolo(false, filtered)
  const id = cardKey(game.offer.value!.cards[0])
  store.ids = [...store.ids.slice(1), 'other-tab']
  await game.acceptSolo()
  assert.equal(store.ids.length, historyLimit)
  assert.equal(store.ids[0], '2')
  assert.deepEqual(store.ids.slice(-2), ['other-tab', id])
})

test('a fresh-only offer cannot replay a question just accepted elsewhere', async t => {
  const store = sharedHistory(t)
  mockQuestionFetch(t, async () => Response.json(trivia.slice(0, 1)))
  const game = useSolo()
  await game.startSolo(false, { ...filtered, freshOnly: true })
  store.ids = [cardKey(game.offer.value!.cards[0])]
  await game.acceptSolo()
  assert.equal(game.solo.value, undefined)
  assert.equal(game.offer.value, undefined)
  assert.match(game.notice.value, /another tab/)
})

test('denied writes retain session history until storage recovers', async t => {
  const store = sharedHistory(t, ['existing'])
  store.denied = true
  mockQuestionFetch(t, async () => Response.json([]))
  const game = useSolo()
  await game.startSolo(false)
  const previous = [...game.recent]
  store.denied = false
  store.ids.push('other-tab')
  await game.startSolo(false)
  assert.equal(new Set(store.ids).size, 22)
  assert.ok(previous.every(id => store.ids.includes(id)))
})

test('blocked reads cannot overwrite unseen history', async t => {
  const store = sharedHistory(t, ['existing'])
  store.blocked = true
  mockQuestionFetch(t, async () => Response.json([]))
  const game = useSolo()
  await game.startSolo(false)
  assert.deepEqual(store.ids, ['existing'])
  assert.equal(game.recent.length, 10)
  store.blocked = false
  await game.startSolo(false)
  assert.equal(new Set(store.ids).size, 21)
})

test('a cancelled game cannot commit when a queued history lock arrives', async t => {
  const store = sharedHistory(t)
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks')
  let release!: () => void
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: (_key: string, commit: () => void) => new Promise<void>(resolve => {
      release = () => { commit(); resolve() }
    }),
  } })
  t.after(() => {
    if (original) Object.defineProperty(navigator, 'locks', original)
    else Reflect.deleteProperty(navigator, 'locks')
  })
  mockQuestionFetch(t, async () => Response.json(trivia.slice(0, 1)))
  const game = useSolo()
  await game.startSolo(false, filtered)
  const accepting = game.acceptSolo()
  game.cancelSolo()
  release()
  await accepting
  assert.equal(game.solo.value, undefined)
  assert.deepEqual(store.ids, [])
})
