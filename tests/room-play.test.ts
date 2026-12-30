import assert from 'node:assert/strict'
import { test } from 'node:test'
import { performanceAwards, type Member, type Room } from '../server/room-play.ts'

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
