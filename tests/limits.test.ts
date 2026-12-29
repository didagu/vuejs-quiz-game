import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkLimit, takeMessage, type MessageWindow } from '../server/limits.ts'

function bucket(capacity: number) {
  const counts = new Map<string, number>()
  return {
    async limit({ key }: { key: string }) {
      const next = (counts.get(key) ?? 0) + 1
      counts.set(key, next)
      return { success: next <= capacity }
    },
  }
}

function request(ip?: string) {
  return new Request('https://quizbolt.example/', {
    headers: ip ? { 'CF-Connecting-IP': ip } : {},
  })
}

test('room creation, reconnect, solo and telemetry have independent allowances', async () => {
  const env = { ROOM_CREATION: bucket(1), SOLO_DECKS: bucket(2), PLAYER_REQUESTS: bucket(3) }
  const guest = request('192.0.2.1')
  for (const [operation, capacity] of [['create', 1], ['solo', 2], ['telemetry', 3], ['connect', 3]] as const) {
    for (let i = 0; i < capacity; i++) assert.equal(await checkLimit(guest, env, operation), undefined)
    const limited = await checkLimit(guest, env, operation)
    assert(limited)
    assert.equal(limited.status, 429)
    assert.equal(limited.headers.get('Retry-After'), '60')
    assert.equal(limited.headers.get('Cache-Control'), 'no-store')
    assert.equal(await checkLimit(request('192.0.2.2'), env, operation), undefined)
  }
  assert.equal(await checkLimit(request(), env, 'create'), undefined)
  assert.equal((await checkLimit(request(), env, 'create'))?.status, 429)
})

test('message limits survive socket attachment serialization and reset after ten seconds', () => {
  const socket: { window?: MessageWindow } = {}
  for (let i = 0; i < 30; i++) assert.ok(takeMessage(socket, 100 + i))
  const resumed = structuredClone(socket)
  assert.equal(takeMessage(resumed, 10_099), false)
  assert.ok(takeMessage({}, 10_099))
  assert.ok(takeMessage(resumed, 10_100))
  assert.equal(resumed.window?.count, 1)
})
