import assert from 'node:assert/strict'
import test from 'node:test'
import { deck } from '../shared/questions.ts'
import { Solo } from '../src/solo.ts'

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
