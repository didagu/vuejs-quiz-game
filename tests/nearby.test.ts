import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isCell, nearby, toCell } from '../shared/nearby.ts'

test('locations are rounded before transmission and only bounded integer cells are accepted', () => {
  assert.deepEqual(toCell(49.01234, -8.45678), { lat: 49012, lon: -8457 })
  assert.ok(isCell(toCell(-90, 180)))
  for (const value of [null, {}, [0, 0], { lat: 0, lon: 1, accuracy: 0 },
    { lat: 90001, lon: 0 }, { lat: 0, lon: -180001 }, { lat: '1', lon: 0 },
    { lat: 1.1, lon: 0 }, toCell(NaN, 0)]) assert.equal(isCell(value), false)
})

test('200 metre cutoff accounts for latitude, diagonals and date line', () => {
  const origin = toCell(0, 0)
  assert.ok(nearby(origin, toCell(.001, .001)))
  assert.ok(!nearby(origin, toCell(.002, 0)))
  assert.ok(!nearby(origin, toCell(0, .002)))
  assert.ok(nearby(toCell(60, 0), toCell(60, .003)))
  assert.ok(!nearby(toCell(60, 0), toCell(60.001, .003)))
  assert.ok(nearby(toCell(0, 179.999), toCell(0, -180)))
  assert.ok(nearby(toCell(90, 0), toCell(90, 180)))
})
