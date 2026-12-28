import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { attachGame } from '../server/game.ts'
import type { ClientEvents, ServerEvents, State } from '../shared/protocol.ts'

type Client = Socket<ServerEvents, ClientEvents>

async function fixture(t: TestContext, options?: Parameters<typeof attachGame>[1]) {
  const server = createServer()
  const game = attachGame(server, options)
  const clients: Client[] = []
  t.after(async () => {
    for (const client of clients) client.disconnect()
    await game.close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')

  return async () => {
    const socket: Client = io(`http://127.0.0.1:${address.port}`, {
      transports: ['websocket'], reconnection: false, forceNew: true, ackTimeout: 1_000,
    })
    clients.push(socket)
    let current: State | undefined
    socket.on('state', state => { current = state })
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('connect_error', reject)
    })
    assert.equal(socket.io.engine.transport.name, 'websocket')

    async function stateWhen(predicate: (state: State) => boolean): Promise<State> {
      if (current && predicate(current)) return current
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          socket.off('state', listener)
          reject(new Error('Timed out waiting for matching state'))
        }, 2_000)
        function listener(state: State) {
          if (!predicate(state)) return
          clearTimeout(timeout)
          socket.off('state', listener)
          resolve(state)
        }
        socket.on('state', listener)
      })
    }

    return { socket, stateWhen }
  }
}

test('WebSocket peers share deadlines and receive server scores after reveal', async t => {
  const connect = await fixture(t, { questionMs: 500, revealMs: 50 })
  const [host, guest] = await Promise.all([connect(), connect()])
  const { session } = await host.socket.emitWithAck('create', 'Host')
  assert(session)
  assert.match(session.code, /^[A-Z2-9]{6}$/)
  assert.match((await host.socket.emitWithAck('start')).error ?? '', /two online/)
  const duplicate = await guest.socket.emitWithAck('join', { name: ' host ', code: session.code })
  assert.match(duplicate.error ?? '', /taken/)
  const joined = await guest.socket.emitWithAck('join', { name: 'Guest', code: session.code.toLowerCase() })
  assert(joined.session)
  assert.match((await guest.socket.emitWithAck('start')).error ?? '', /host/)
  assert.deepEqual(await host.socket.emitWithAck('start'), {})
  let hostId = ''
  let guestId = ''
  let hostScore = 0
  let guestScore = 0
  let previousRound = ''

  for (let round = 1; round <= 5; round++) {
    const [first, second] = await Promise.all([
      host.stateWhen(state => state.phase === 'question' && state.round === round),
      guest.stateWhen(state => state.phase === 'question' && state.round === round),
    ])
    hostId = first.me
    guestId = second.me
    assert.equal(first.deadline, second.deadline)
    assert.equal(first.roundId, second.roundId)
    assert.deepEqual(first.question, second.question)
    assert.equal(first.correct, undefined)
    assert.equal(second.explanation, undefined)
    assert(first.question && !('correct' in first.question))
    assert(!('explanation' in first.question))
    assert.equal(first.players.find(player => player.id === hostId)?.score, hostScore)
    assert.match((await host.socket.emitWithAck('answer', { roundId: previousRound, choice: 0 })).error ?? '', /closed/)
    assert.match((await host.socket.emitWithAck('answer', { roundId: first.roundId, choice: -1 })).error ?? '', /answers/)
    assert.deepEqual(await host.socket.emitWithAck('answer', { roundId: first.roundId, choice: 0 }), {})
    assert.match((await host.socket.emitWithAck('answer', { roundId: first.roundId, choice: 1 })).error ?? '', /locked/)
    const locked = await guest.stateWhen(state => state.players.some(player => player.id === hostId && player.answered))
    assert.equal(locked.choice, null)
    assert.deepEqual(await guest.socket.emitWithAck('answer', { roundId: first.roundId, choice: 1 }), {})
    const reveal = await host.stateWhen(state => state.phase === 'reveal' && state.round === round)
    assert(reveal.deadline < first.deadline)
    assert(reveal.explanation)
    hostScore += reveal.correct === 0 ? 100 : 0
    guestScore += reveal.correct === 1 ? 100 : 0
    assert.equal(reveal.players.find(player => player.id === hostId)?.score, hostScore)
    assert.equal(reveal.players.find(player => player.id === guestId)?.score, guestScore)
    assert.match((await host.socket.emitWithAck('answer', { roundId: first.roundId, choice: 0 })).error ?? '', /closed/)
    previousRound = first.roundId
  }
  const finished = await host.stateWhen(state => state.phase === 'finished')
  assert.deepEqual(finished.players.map(player => player.score), [hostScore, guestScore].sort((a, b) => b - a))
  assert.deepEqual(await host.socket.emitWithAck('start'), {})
  const restarted = await host.stateWhen(state => state.phase === 'question' && state.round === 1)
  assert(restarted.players.every(player => player.score === 0))
  assert.notEqual(restarted.roundId, previousRound)
})

test('room survives host disconnect, restores the locked choice and closes on its deadline', async t => {
  const connect = await fixture(t, { questionMs: 400, revealMs: 100 })
  const [host, guest] = await Promise.all([connect(), connect()])
  const { session } = await host.socket.emitWithAck('create', 'Host')
  assert(session)
  await guest.socket.emitWithAck('join', { name: 'Guest', code: session.code })
  await host.socket.emitWithAck('start')
  const started = await host.stateWhen(state => state.phase === 'question')
  await host.socket.emitWithAck('answer', { roundId: started.roundId, choice: 0 })
  host.socket.disconnect()

  const migrated = await guest.stateWhen(state => state.host === state.me)
  assert.equal(migrated.players.find(player => player.id === started.me)?.online, false)
  const returning = await connect()
  assert.match((await returning.socket.emitWithAck('resume', { code: session.code, token: 'invalid' })).error ?? '', /expired/)
  assert.deepEqual((await returning.socket.emitWithAck('resume', session)).session, session)
  const resumed = await returning.stateWhen(state => state.phase === 'question')
  assert.equal(resumed.me, started.me)
  assert.equal(resumed.deadline, started.deadline)
  assert.equal(resumed.choice, 0)
  assert.equal(resumed.host, migrated.me)
  assert.match((await returning.socket.emitWithAck('answer', { roundId: resumed.roundId, choice: 1 })).error ?? '', /locked/)

  const timedOut = await guest.stateWhen(state => state.phase === 'reveal')
  assert(timedOut.now >= resumed.deadline)
  assert.equal(timedOut.players.find(player => player.id === migrated.me)?.score, 0)
  assert.match((await guest.socket.emitWithAck('answer', { roundId: resumed.roundId, choice: 0 })).error ?? '', /closed/)
  await returning.socket.emitWithAck('leave')
  const outsider = await connect()
  assert.match((await outsider.socket.emitWithAck('resume', session)).error ?? '', /expired/)
})

for (const departure of ['leave', 'disconnect'] as const) {
  test(`round reveals when the last unanswered player uses ${departure}`, async t => {
    const connect = await fixture(t, { questionMs: 10_000 })
    const [host, guest] = await Promise.all([connect(), connect()])
    const { session } = await host.socket.emitWithAck('create', 'Host')
    assert(session)
    await guest.socket.emitWithAck('join', { name: 'Guest', code: session.code })
    assert.deepEqual(await host.socket.emitWithAck('start'), {})
    const question = await host.stateWhen(state => state.phase === 'question')
    assert.deepEqual(await host.socket.emitWithAck('answer', { roundId: question.roundId, choice: 0 }), {})

    if (departure === 'leave') {
      assert.deepEqual(await guest.socket.emitWithAck('leave'), {})
    } else {
      guest.socket.disconnect()
    }

    const revealed = await host.stateWhen(state => state.phase === 'reveal')
    assert.equal(revealed.roundId, question.roundId)
    assert(revealed.now < question.deadline)
    assert.equal(revealed.players.find(player => player.name === 'Guest')?.online, departure === 'leave' ? undefined : false)
  })
}

test('empty rooms expire after the reconnect grace period', async t => {
  const connect = await fixture(t, { emptyRoomMs: 20 })
  const host = await connect()
  const { session } = await host.socket.emitWithAck('create', 'Host')
  assert(session)
  host.socket.disconnect()
  await new Promise(resolve => setTimeout(resolve, 75))
  const returning = await connect()
  assert.match((await returning.socket.emitWithAck('resume', session)).error ?? '', /expired/)
})
