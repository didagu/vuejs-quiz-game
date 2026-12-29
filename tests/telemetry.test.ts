import assert from 'node:assert/strict'
import test from 'node:test'
import { receiveSoloTelemetry } from '../server/telemetry.ts'

const origin = 'https://quizbolt.example'
const allowed = {
  event: 'quiz_start_resolved', attemptId: '9817fd41-7171-45d3-94a9-46222d7ebe08',
  mode: 'custom', outcome: 'started', durationMs: 220, rounds: 5, deckSource: 'provider',
}
function request(body: string, headers: HeadersInit = { Origin: origin, 'Content-Type': 'application/json' }) {
  return new Request(origin + '/api/telemetry', { method: 'POST', headers, body })
}

test('only allowlisted solo fields are recorded, even with unrelated identifiers in the payload', async t => {
  const log = t.mock.method(console, 'log', () => {})
  const response = await receiveSoloTelemetry(request(JSON.stringify({
    ...allowed, name: 'Example player', code: 'ABCDEF', prompt: 'Example question', answer: 'Example answer',
  })), origin)
  assert.equal(response.status, 204)
  assert.equal(log.mock.callCount(), 1)
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), allowed)
})

test('invalid, cross-origin, live and oversized events are rejected without logging', async t => {
  const log = t.mock.method(console, 'log', () => {})
  const payload = JSON.stringify(allowed)
  assert.equal((await receiveSoloTelemetry(request(payload, { Origin: 'https://outside.example', 'Content-Type': 'application/json' }), origin)).status, 403)
  assert.equal((await receiveSoloTelemetry(request(payload, { Origin: origin }), origin)).status, 415)
  for (const value of [
    { ...allowed, mode: 'live' }, { ...allowed, attemptId: 'not-uuid' },
    { ...allowed, outcome: 'unknown' }, { ...allowed, durationMs: -1 },
    { ...allowed, rounds: 21 }, { ...allowed, deckSource: 'unknown' },
  ]) {
    assert.equal((await receiveSoloTelemetry(request(JSON.stringify(value)), origin)).status, 400)
  }
  assert.equal((await receiveSoloTelemetry(request('{'), origin)).status, 400)
  assert.equal((await receiveSoloTelemetry(request(JSON.stringify({ ...allowed, pad: 'x'.repeat(512) })), origin)).status, 413)
  assert.equal(log.mock.callCount(), 0)
})
