import {test} from 'node:test'
import assert from 'node:assert/strict'
import type { State } from '../shared/protocol.ts'
import { resultTitle } from '../src/results.ts'

test('winning title follows frozen scores after departure, team ties and shared goals', () => {
  const room = { players: [{name:'Sam', score:0}], standings:[{name:'Pat', score:500},{name:'Sam', score:0}] } as State
  assert.equal(resultTitle(room), 'Pat wins!')
  room.teams = [{name:'Blue', score:200},{name:'Gold', score:300}]
  assert.equal(resultTitle(room), 'Team Gold wins!')
  room.teams[1].score = 200
  assert.equal(resultTitle(room), 'Shared victory!')
  delete room.teams
  room.coop = { goal: 70, attempts: 10, correct:7 }
  assert.equal(resultTitle(room), 'Goal reached together!')
  room.coop.correct = 6
  assert.match(resultTitle(room), /practising/)
})
