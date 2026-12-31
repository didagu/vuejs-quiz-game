import test from 'node:test'
import assert from 'node:assert/strict'
import { deck } from '../shared/questions.ts'
import { Solo } from '../src/solo.ts'
import { challengeOutcome, emptyProgress, record, retryCards, type Result } from '../src/progress.ts'

test('recap includes timeouts, wrong picks and correct answers only on finish', () => {
  const cards = deck(3)
  let now = 0
  const solo = new Solo(10, () => now, cards)
  solo.answer(cards[0].correct)
  solo.next()
  solo.answer((cards[1].correct + 1) % 4)
  solo.next()
  now = 10000
  solo.expire()
  assert.equal(solo.state.review, undefined)
  solo.next()
  const review = solo.state.review as unknown as Result[]
  assert.deepEqual(review.map(item => item.status), ['correct', 'wrong', 'missed'])
  const retry = retryCards(review)
  assert.equal(retry.length, 2)
  for (const item of retry) {
    assert.equal(item.options[item.correct], review.find(r => r.prompt === item.prompt)?.answer)
    assert.notEqual(item.prompt, cards[0].prompt)
  }
})

test('first daily result sticks, consecutive days extend streaks and gaps reset them', () => {
  const progress = emptyProgress()
  const review = deck(10).map(c => ({ ...c, choice: c.correct, status: 'correct' as const, answer: c.options[c.correct] }))
  const daily = (day: string) => ({ kind: 'daily' as const, day: '2026-12-' + day })
  record(progress, review, '1', false, daily('11'))
  record(progress, review.map(c => ({ ...c, status: 'wrong' })), '2', false, daily('11'))
  assert.equal(progress.daily?.grid, '🟩🟩🟩🟩🟩\n🟩🟩🟩🟩🟩')
  record(progress, review, '3', false, daily('12'))
  assert.equal(progress.daily?.streak, 2)
  record(progress, review, '4', false, daily('14'))
  assert.equal(progress.daily?.streak, 1)
  assert.equal(progress.daily?.best, 2)
})

test('duplicate final states and waiting seats do not count. Solo practice retains the live recap', () => {
  const progress = emptyProgress()
  const review: Result[] = deck(3).map(c => ({ ...c, status: 'correct', choice: c.correct, answer: c.options[c.correct] }))
  review[0].status = 'waiting'
  assert.equal(record(progress, review, '1', true), true)
  assert.equal(record(progress, review, '1', true), false)
  assert.equal(record(progress, [review[0]], 'watcher', true), false)
  record(progress, review, '2', false, { kind: 'retry' })
  assert.equal(progress.games, 2)
  assert.deepEqual(progress.answers, { right: 4, total: 4 })
  assert.equal(progress.best, 2)
  assert.equal(progress.live?.id, '1')
  assert.equal(progress.last?.id, '2')
  assert.equal(Object.keys(progress.questions).length, 2)
})

test('sitting out breaks a streak without adding an attempt', () => {
  const progress = emptyProgress()
  const review: Result[] = deck(3).map(c => ({ ...c, choice: c.correct, answer: c.options[c.correct], status: 'correct' }))
  review[1].status = 'waiting'
  record(progress, review, 'waiting', true)
  assert.equal(progress.best, 1)
  assert.deepEqual(progress.answers, { right: 2, total: 2 })
})

test('daily saves points separately and challenges compare legacy links by correct count', () => {
  const progress = emptyProgress()
  const review: Result[] = deck(2).map(c => ({ ...c, choice: c.correct, answer: c.options[c.correct], status: 'correct', points: 135 }))
  const daily = { kind: 'daily', day: '2026-12-01' } as const
  record(progress, review, 'first', false, daily)
  record(progress, review.map(r => ({ ...r, points: 200 })), 'practice', false, daily)
  assert.equal(progress.daily?.score, 2)
  assert.equal(progress.daily?.points, 270)
  const link = { kind: 'challenge', target: 2 } as const
  assert.equal(challengeOutcome(link, review), 'It’s a tie!')
  assert.equal(challengeOutcome({ ...link, points: 270 }, review), 'It’s a tie!')
  assert.equal(challengeOutcome({ ...link, points: 269 }, review), 'You won!')
  assert.equal(challengeOutcome({ ...link, points: 271 }, review), 'Your friend won!')
})
