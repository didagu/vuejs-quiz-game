import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { unstable_dev } from 'wrangler'
import type { Command, Reply, ServerMessage, State } from '../shared/protocol.ts'

const cell = { lat: 49123, lon: 8123 }
const enable = { type: 'nearby', cell } as const

test('only consenting hosts of joinable lobbies appear in nearby search', { timeout: 30000 }, async t => {
  const worker = await unstable_dev('server/index.ts', {
    local: true, port: 0, vars: { TRIVIA_URL: 'off' }, persist: false, logLevel: 'error',
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  })
  const sockets: WebSocket[] = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await worker.stop()
  })

  async function connect(room: string, name: string) {
    const socket = new WebSocket(`ws://${worker.address}:${worker.port}/ws/${room}`)
    sockets.push(socket)
    const events = new EventTarget()
    const snapshots: State[] = []
    socket.onmessage = event => {
      const message: ServerMessage = JSON.parse(event.data)
      if (message.type === 'state') snapshots.push(message.state)
      else events.dispatchEvent(new CustomEvent('ack', { detail: message }))
    }
    async function send(command: Command): Promise<Reply> {
      const ack = once(events, 'ack', { signal: AbortSignal.timeout(5000) })
      socket.send(JSON.stringify(command))
      return (await ack)[0].detail
    }
    async function stateWhen(predicate: (state: State) => boolean, timeout = 2000) {
      for (let i = 0; i < timeout / 20; i++) {
        const state = snapshots.at(-1)
        if (state && predicate(state)) return state
        await delay(20)
      }
      assert.fail('Expected room state did not arrive')
    }
    await once(socket, 'open')
    const { session, error } = await send({ type: room === 'new' ? 'create' : 'join', name })
    assert(session, error)
    return { send, stateWhen, socket, snapshots, code: session.code }
  }

  const url = `http://${worker.address}:${worker.port}/api/nearby`
  const post = (at: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(at) })
  async function search(at = cell) {
    const response = await post(at)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }

  // Room lifecycle changes remove listings in the background.
  async function expectRemoved() {
    for (let i = 0; i < 8; i++) {
      const result = await search()
      if (Array.isArray(result) && !result.length) return
      await delay(50)
    }
    assert.deepEqual(await search(), [])
  }

  assert.equal((await fetch(url)).status, 405)
  assert.equal((await post({ ...cell, lat: 49.123 })).status, 400)
  assert.equal((await post({ ...cell, code: 'ABCDEF' })).status, 400)
  const host = await connect('new', 'Host')
  const { code } = host
  const guest = await connect(code, 'Guest')
  const guestId = (await guest.stateWhen(state => !state.nearby)).me
  assert.match((await guest.send(enable)).error ?? '', /host/i)
  assert.deepEqual(await search(), [])
  assert.equal((await host.send(enable)).error, undefined)
  await host.stateWhen(state => state.nearby === true)
  assert.deepEqual(await search(), [{ code, host: 'Host' }])
  assert.deepEqual(await search({ ...cell, lat: cell.lat + 2 }), [])
  assert.equal((await host.send({ type: 'nearby', cell: null })).error, undefined)
  assert.deepEqual(await search(), [])

  await host.send(enable)
  assert.equal((await host.send({ type: 'transfer', id: guestId })).error, undefined)
  await guest.stateWhen(state => state.host === guestId && !state.nearby)
  await expectRemoved()
  await guest.send(enable)
  assert.deepEqual(await search(), [{ code, host: 'Guest' }])
  guest.socket.close()
  const dropped = await host.stateWhen(state => !state.nearby && state.players.some(p => !p.online))
  assert.equal(dropped.host, guestId)
  await expectRemoved()
  const migrated = await host.stateWhen(state => state.host === state.me, 13_000)
  assert(migrated.now >= dropped.now + 9_900)

  await host.send(enable)
  assert.deepEqual(await search(), [{ code, host: 'Host' }])
  for (let i = 0; i < 10; i++) await connect(code, 'Member' + i)
  await expectRemoved()
  const offline = (await host.stateWhen(state => state.players.length === 12)).players.find(p => p.id === guestId)
  assert(offline)
  await host.send({ type: 'remove', id: offline.id })
  await host.send(enable)
  assert.deepEqual(await search(), [{ code, host: 'Host' }])
  assert.equal((await host.send({ type: 'start' })).error, undefined)
  await expectRemoved()
  assert.doesNotMatch(JSON.stringify([host.snapshots, guest.snapshots]), /"(?:cell|lat|lon|latitude|longitude)":/)
})
