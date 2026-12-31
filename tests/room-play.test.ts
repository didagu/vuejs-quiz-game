import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultRules } from '../shared/protocol.ts'
import { speedBonus } from '../shared/scoring.ts'
import { scoreRound, personalReview, parseRules, performanceAwards, type Member, type Room } from '../server/room-play.ts'

test('awards credit shared streaks, balanced halves and closing a deficit without counting late starts', () => {
  const seat = (name: string, history: Member['history']): Member => ({
    id: name, name, history, online: true, token: name, choice: null, score: 0, answered: false,
  })
  const room: Room = {
    code: 'ABC123', host: 'A', phase: 'finished', round: 6, roundId: '', deadline: 0, expiresAt: 0,
    cards: Array(6).fill({ correct: 0 }),
    players: [
      seat('A', [0, 0, 0, 1, null, 1]),
      seat('B', [1, 1, 0, 0, 0, 1]),
      seat('C', [0, 1, 0, 1, 0, 1]),
      seat('Late', ['waiting', 'waiting', 'waiting', 0, 0, 0]),
    ],
  }
  assert.deepEqual(performanceAwards(room), [
    { title: 'Longest streak', name: 'A, B, Late', value: '3 in a row' },
    { title: 'Most consistent', name: 'B, C', value: 'At least 33% in each half' },
    { title: 'Comeback', name: 'B', value: 'Caught up from 200 points behind' },
  ])
})

test('answer reading defaults to four seconds and accepts only the offered durations', () => {
  assert.equal(defaultRules.revealSeconds, 4)
  for (const revealSeconds of [0, 4, 8, 15]) {
    assert.equal(parseRules({ ...defaultRules, revealSeconds })?.revealSeconds, revealSeconds)
  }
  for (const revealSeconds of [-1, '0', null, 2]) {
    assert.equal(parseRules({ ...defaultRules, revealSeconds }), undefined)
  }
})

test('speed uses bounded time and room rules cannot turn it off', () => {
  assert.deepEqual(parseRules({ ...defaultRules, scoring: 'flat' }), defaultRules)
  assert.deepEqual([1200, 505, 0, -1].map(ms => speedBonus(ms, 1000)), [100, 51, 0, 0])
})

test('speed awards count earned points for teams, reviews and comebacks', () => {
  const room: Room = {
    code: 'ABC123', host: 'A', phase: 'question', round: 1, roundId: '', deadline: 0, expiresAt: 0,
    cards: Array(2).fill({ correct: 0, options: ['a', 'b'] }),
    teams: [{ name: 'Blue', score: 0 }],
    players: ['A', 'B'].map((name, i) => ({
      id: name, name, online: true, token: name, choice: 0, score: 0, answered: true,
      team: 'Blue', bonus: i ? [30, 100] : [70, 10],
    })),
  }
  scoreRound(room)
  room.round++
  scoreRound(room)
  assert.equal(room.teams?.[0].score, 610)
  assert.deepEqual(personalReview(room, room.players[1]).map(r => r.points), [130, 200])
  assert.deepEqual(performanceAwards(room).find(a => a.title === 'Comeback'),
    { title: 'Comeback', name: 'B', value: 'Caught up from 40 points behind' })
})
