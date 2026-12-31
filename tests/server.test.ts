import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { unstable_dev } from 'wrangler'
import type { Command, ServerMessage as Message, Reply, State } from '../shared/protocol.ts'
import type { QuizEvent } from '../shared/telemetry.ts'

async function fixture(t: TestContext, vars: Record<string, string> = {}, inspect = false) {
  const worker = await unstable_dev('server/index.ts', {
    local: true,
    port: 0,
    vars: { TRIVIA_URL: 'off', ...vars },
    persist: false,
    inspect,
    logLevel: inspect ? 'log' : 'error',
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  })
  const sockets: WebSocket[] = []
  t.after(async () => {
    for (const socket of sockets) socket.close()
    await worker.stop()
  })

  return async (room: string) => {
    const socket = new WebSocket(`ws://${worker.address}:${worker.port}/ws/${room}`)
    sockets.push(socket)
    const closed = new Promise<CloseEvent>(resolve => socket.addEventListener('close', resolve, { once: true }))
    const messages = new EventTarget()
    let current: State | undefined
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data)) as Message
      if (message.type === 'state') current = message.state
      messages.dispatchEvent(new CustomEvent<Message>(message.type, { detail: message }))
    })
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error(`WebSocket upgrade failed: ${socket.url}`)), { once: true })
    })

    function receive<T>(type: Message['type'], select: (message: Message) => T | undefined): Promise<T> {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          messages.removeEventListener(type, listener)
          reject(new Error(`Timed out waiting for matching ${type} on ${socket.url}`))
        }, 7_000)
        function listener(event: Event) {
          const value = select((event as CustomEvent<Message>).detail)
          if (value === undefined) return
          clearTimeout(timeout)
          messages.removeEventListener(type, listener)
          resolve(value)
        }
        messages.addEventListener(type, listener)
      })
    }

    function ackWhen(predicate: (reply: Reply) => boolean): Promise<Reply> {
      return receive('ack', message => {
        if (message.type !== 'ack') return
        const { type, ...reply } = message
        if (predicate(reply)) return reply
      })
    }

    function send(command: Command): Promise<Reply> {
      const ack = ackWhen(() => true)
      socket.send(JSON.stringify(command))
      return ack
    }

    async function stateWhen(predicate: (state: State) => boolean): Promise<State> {
      if (current && predicate(current)) return current
      return receive('state', message => {
        if (message.type === 'state' && predicate(message.state)) return message.state
      })
    }

    return { socket, closed, send, ackWhen, stateWhen }
  }
}

test('WebSocket peers share deadlines and receive server scores after reveal', async t => {
  const connect = await fixture(t, { QUESTION_MS: '3000', REVEAL_MS: '350' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  assert.match(session.code, /^[A-Z2-9]{6}$/)
  assert.match((await host.send({ type: 'start' })).error ?? '', /two online/)
  const duplicatePeer = await connect(session.code)
  const duplicate = await duplicatePeer.send({ type: 'join', name: ' host ' })
  assert.match(duplicate.error ?? '', /taken/)
  const guest = await connect(session.code)
  const joined = await guest.send({ type: 'join', name: 'Guest' })
  assert(joined.session)
  assert.match((await guest.send({ type: 'start' })).error ?? '', /host/)
  assert.deepEqual(await host.send({ type: 'start' }), {})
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
    assert.match((await host.send({ type: 'answer', roundId: previousRound, choice: 0 })).error ?? '', /closed/)
    assert.match((await host.send({ type: 'answer', roundId: first.roundId, choice: -1 })).error ?? '', /answers/)
    assert.deepEqual(await host.send({ type: 'answer', roundId: first.roundId, choice: 0 }), {})
    assert.match((await host.send({ type: 'answer', roundId: first.roundId, choice: 1 })).error ?? '', /locked/)
    const locked = await guest.stateWhen(state => state.players.some(player => player.id === hostId && player.answered))
    assert.equal(locked.choice, null)
    assert.equal(locked.points, undefined)
    assert.deepEqual(await guest.send({ type: 'answer', roundId: first.roundId, choice: 1 }), {})
    const reveal = await host.stateWhen(state => state.phase === 'reveal' && state.round === round)
    assert(reveal.deadline < first.deadline)
    assert(reveal.explanation)
    const guestReveal = await guest.stateWhen(state => state.phase === 'reveal' && state.round === round)
    for (const [choice, points] of [reveal.points, guestReveal.points].entries()) {
      if (reveal.correct === choice) assert(points && points >= 100 && points <= 200)
      else assert.equal(points, 0)
    }
    hostScore += reveal.points!
    guestScore += guestReveal.points!
    assert.equal(reveal.players.find(player => player.id === hostId)?.score, hostScore)
    assert.equal(reveal.players.find(player => player.id === guestId)?.score, guestScore)
    assert.match((await host.send({ type: 'answer', roundId: first.roundId, choice: 0 })).error ?? '', /closed/)
    previousRound = first.roundId
  }
  const finished = await host.stateWhen(state => state.phase === 'finished')
  assert.deepEqual(finished.players.map(player => player.score), [hostScore, guestScore].sort((a, b) => b - a))
  assert.deepEqual(await host.send({ type: 'start' }), {})
  assert.equal(finished.review?.length, finished.total)
  assert(finished.review?.every(item => item.prompt && item.answer && item.explanation))
  const countdown = await host.stateWhen(state => state.phase === 'countdown')
  const guestCountdown = await guest.stateWhen(state => state.phase === 'countdown')
  assert.equal(countdown.deadline, guestCountdown.deadline)
  assert.equal(countdown.duration, 3000)
  assert.equal(countdown.question, undefined)
  assert.equal(countdown.review, undefined)
  assert.match((await host.send({ type: 'start' })).error ?? '', /running/)
  host.socket.close()
  await guest.stateWhen(s => s.phase === 'countdown' && s.players.some(p => !p.online))
  const opening = await guest.stateWhen(s => s.phase === 'question')
  assert.deepEqual(await guest.send({ type: 'answer', roundId: opening.roundId, choice: 0 }), {})
  const returning = await connect(session.code)
  assert.deepEqual((await returning.send({ type: 'resume', token: session.token })).session, session)
  const restarted = await returning.stateWhen(state => state.phase === 'question' && state.round === 1)
  assert.equal(restarted.host, hostId)
  assert.equal(restarted.roundId, opening.roundId)
  assert.deepEqual(await returning.send({ type: 'answer', roundId: opening.roundId, choice: 1 }), {})
  assert(restarted.now >= countdown.deadline)
  assert.equal(restarted.review, undefined)
  assert(restarted.players.every(player => player.score === 0))
  assert.notEqual(restarted.roundId, previousRound)
})

test('room survives host disconnect, restores the locked choice and closes on its deadline', async t => {
  const connect = await fixture(t, { QUESTION_MS: '2500', REVEAL_MS: '700' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const started = await host.stateWhen(state => state.phase === 'question')
  assert.deepEqual(await host.send({ type: 'answer', roundId: started.roundId, choice: 0 }), {})
  host.socket.close()

  const offline = await guest.stateWhen(state => state.players.some(player => !player.online))
  assert.equal(offline.host, started.me)
  const invalid = await connect(session.code)
  assert.match((await invalid.send({ type: 'resume', token: 'invalid' })).error ?? '', /expired/)
  const returning = await connect(session.code)
  assert.deepEqual((await returning.send({ type: 'resume', token: session.token })).session, session)
  const resumed = await returning.stateWhen(state => state.phase === 'question')
  assert.equal(resumed.me, started.me)
  assert.equal(resumed.deadline, started.deadline)
  assert.equal(resumed.choice, 0)
  assert.equal(resumed.host, started.me)
  assert.match((await returning.send({ type: 'answer', roundId: resumed.roundId, choice: 1 })).error ?? '', /locked/)

  const timedOut = await guest.stateWhen(state => state.phase === 'reveal')
  assert(timedOut.now >= resumed.deadline)
  assert.equal(timedOut.players.find(player => player.id === offline.me)?.score, 0)
  assert.match((await guest.send({ type: 'answer', roundId: resumed.roundId, choice: 0 })).error ?? '', /closed/)
  assert.deepEqual(await returning.send({ type: 'leave' }), {})
  await guest.stateWhen(s => s.host === s.me)
  const outsider = await connect(session.code)
  assert.match((await outsider.send({ type: 'resume', token: session.token })).error ?? '', /expired/)
})

test('a host refreshing across rounds can still answer after the guest, even in a short round', async t => {
  const connect = await fixture(t, { QUESTION_MS: '3500', REVEAL_MS: '600' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const first = await host.stateWhen(s => s.phase === 'question')
  const answer = { type: 'answer', roundId: first.roundId, choice: 0 } as const
  for (const peer of [host, guest]) assert.deepEqual(await peer.send(answer), {})
  await host.stateWhen(s => s.phase === 'reveal')
  host.socket.close()
  await guest.stateWhen(s => s.players.some(p => !p.online))

  const next = await guest.stateWhen(s => s.round === 2 && s.phase === 'question')
  const second = { ...answer, roundId: next.roundId }
  assert.deepEqual(await guest.send(second), {})
  const pending = await guest.stateWhen(s => s.players.some(p => p.id === s.me && p.answered))
  assert.equal(pending.phase, 'question')
  assert.equal(pending.host, first.me)
  assert(pending.players.find(p => p.id === first.me)?.waiting)
  const late = await connect(session.code)
  const { session: fresh } = await late.send({ type: 'join', name: 'Late' })
  assert(fresh)
  assert.match((await late.send(second)).error ?? '', /watching/)
  late.socket.close()
  const stillLate = await connect(session.code)
  assert((await stillLate.send({ type: 'resume', token: fresh.token })).session)
  assert.match((await stillLate.send(second)).error ?? '', /watching/)

  const returning = await connect(session.code)
  assert.deepEqual((await returning.send({ type: 'resume', token: session.token })).session, session)
  const resumed = await returning.stateWhen(s => s.phase === 'question')
  assert.equal(resumed.host, resumed.me)
  assert.equal(resumed.deadline, next.deadline)
  assert.deepEqual(await returning.send(second), {})
  const reveal = await guest.stateWhen(s => s.phase === 'reveal' && s.round === 2)
  assert(reveal.now < next.deadline)
})

test('a player offline for a whole question gets reconnect time without a missed co-op attempt', async t => {
  const connect = await fixture(t, { QUESTION_MS: '1200', REVEAL_MS: '500' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  const joined = await guest.send({ type: 'join', name: 'Guest' })
  assert(joined.session)
  const rules = { mode: 'coop', goal: 60, suddenDeath: false, revealSeconds: 4 } as const
  assert.deepEqual(await host.send({ type: 'rules', rules }), {})
  assert.deepEqual(await host.send({ type: 'start' }), {})
  for (let round = 1; round <= 4; round++) {
    const { roundId } = await host.stateWhen(s => s.phase === 'question' && s.round === round)
    for (const peer of [host, guest]) assert.deepEqual(await peer.send({ type: 'answer', roundId, choice: 0 }), {})
  }
  await guest.stateWhen(s => s.phase === 'reveal' && s.round === 4)
  guest.socket.close()
  await host.stateWhen(s => s.players.some(p => !p.online))
  const last = await host.stateWhen(s => s.phase === 'question' && s.round === 5)
  assert(last.players.find(p => !p.online)?.waiting)
  assert.deepEqual(await host.send({ type: 'answer', roundId: last.roundId, choice: 0 }), {})
  const reveal = await host.stateWhen(s => s.phase === 'reveal' && s.round === 5)
  assert(reveal.now >= last.deadline)
  assert.equal(reveal.coop?.attempts, 9)
  await host.stateWhen(s => s.phase === 'finished')
  const returning = await connect(session.code)
  assert((await returning.send({ type: 'resume', token: joined.session.token })).session)
  const finished = await returning.stateWhen(s => s.phase === 'finished')
  assert.equal(finished.review?.at(-1)?.status, 'waiting')
})

for (const departure of ['leave', 'disconnect'] as const) {
  test(`round reveals when the last unanswered player uses ${departure}`, async t => {
    const connect = await fixture(t, { QUESTION_MS: '10000', REVEAL_MS: '500' })
    const host = await connect('new')
    const { session } = await host.send({ type: 'create', name: 'Host' })
    assert(session)
    const guest = await connect(session.code)
    assert((await guest.send({ type: 'join', name: 'Guest' })).session)
    const rules = { mode: 'coop', goal: 60, suddenDeath: false, revealSeconds: 4 } as const
    assert.deepEqual(await host.send({ type: 'rules', rules }), {})
    assert.deepEqual(await host.send({ type: 'start' }), {})
    const question = await host.stateWhen(state => state.phase === 'question')
    assert.deepEqual(await host.send({ type: 'answer', roundId: question.roundId, choice: 0 }), {})

    if (departure === 'leave') {
      assert.deepEqual(await guest.send({ type: 'leave' }), {})
    } else {
      guest.socket.close()
      const offline = await host.stateWhen(s => s.players.some(player => !player.online))
      assert.equal(offline.phase, 'question')
    }

    const revealed = await host.stateWhen(state => state.phase === 'reveal')
    assert.equal(revealed.roundId, question.roundId)
    assert(revealed.now < question.deadline)
    if (departure === 'disconnect') assert(revealed.now >= question.now + 5_000)
    assert.equal(revealed.players.find(player => player.name === 'Guest')?.online, departure === 'leave' ? undefined : false)
    if (departure === 'disconnect') {
      assert.equal(revealed.coop?.attempts, 2)
      const next = await host.stateWhen(s => s.phase === 'question' && s.round === 2)
      assert(next.players.find(p => !p.online)?.waiting)
      assert.deepEqual(await host.send({ type: 'answer', roundId: next.roundId, choice: 0 }), {})
      const second = await host.stateWhen(s => s.phase === 'reveal' && s.round === 2)
      assert.equal(second.coop?.attempts, 3)
    }
  })
}

test('empty rooms expire after the reconnect grace period', async t => {
  const connect = await fixture(t, { EMPTY_ROOM_MS: '100' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  host.socket.close()
  await host.closed
  await new Promise(resolve => setTimeout(resolve, 400))
  const returning = await connect(session.code)
  assert.match((await returning.send({ type: 'resume', token: session.token })).error ?? '', /expired/)
})

test('resuming a live session replaces its socket without marking the player offline', async t => {
  const connect = await fixture(t)
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const original = await host.stateWhen(state => state.phase === 'lobby')

  const replacement = await connect(session.code)
  assert.deepEqual((await replacement.send({ type: 'resume', token: session.token })).session, session)
  const resumed = await replacement.stateWhen(state => state.phase === 'lobby')
  assert.equal(resumed.me, original.me)
  assert.equal(resumed.host, original.host)
  assert.equal(resumed.players.find(player => player.id === original.me)?.online, true)
  assert.equal((await host.closed).code, 4001)
})

test('separate room codes isolate simultaneous games and their player lists', async t => {
  const connect = await fixture(t)
  const [first, second] = await Promise.all([connect('new'), connect('new')])
  const [{ session: a }, { session: b }] = await Promise.all([
    first.send({ type: 'create', name: 'Host' }),
    second.send({ type: 'create', name: 'Host' }),
  ])
  assert(a && b)
  assert.notEqual(a.code, b.code)
  const wrongRoom = await connect(b.code)
  assert.match((await wrongRoom.send({ type: 'resume', token: a.token })).error ?? '', /expired/)
  const guest = await connect(a.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  assert.deepEqual(await first.send({ type: 'start' }), {})
  const playing = await guest.stateWhen(state => state.phase === 'question')
  assert.equal(playing.code, a.code)
  assert.equal(playing.players.length, 2)
  assert.match((await second.send({ type: 'start' })).error ?? '', /two online/)
  const waiting = await second.stateWhen(state => state.phase === 'lobby')
  assert.equal(waiting.code, b.code)
  assert.equal(waiting.players.length, 1)
})

async function provider(t: TestContext, respond: RequestListener) {
  const server = createServer(respond)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  return `http://127.0.0.1:${address.port}/v2/questions`
}

async function delayedProvider(t: TestContext) {
  const events = new EventEmitter()
  let released = false
  const url = await provider(t, async (_, response) => {
    if (!released) {
      const release = once(events, 'release')
      events.emit('entered')
      await release
    }
    response.writeHead(429).end()
  })
  function release() {
    released = true
    events.emit('release')
  }
  t.after(release)
  return { url, events, release }
}

test('a guest can leave while a deck loads and the pending start rechecks the player count', async t => {
  const loading = await delayedProvider(t)
  const connect = await fixture(t, { TRIVIA_URL: loading.url })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  await host.stateWhen(state => state.players.length === 2)

  const entered = once(loading.events, 'entered', { signal: AbortSignal.timeout(5_000) })
  const start = host.send({ type: 'start' })
  await entered
  try {
    assert.deepEqual(await guest.send({ type: 'leave' }), {})
    const waiting = await host.stateWhen(state => state.players.length === 1)
    assert.equal(waiting.phase, 'lobby')
  } finally {
    loading.release()
  }
  assert.match((await start).error ?? '', /two online/)
  const replacement = await connect(session.code)
  assert((await replacement.send({ type: 'join', name: 'Guest' })).session)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  await replacement.stateWhen(state => state.phase === 'question')
})

test('a start submitted during configuration cannot consume the pending deck', async t => {
  const loading = await delayedProvider(t)
  const connect = await fixture(t, { TRIVIA_URL: loading.url })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  const settings = { count: 20, seconds: 30, categories: [], difficulties: [], tags: [] }
  const entered = once(loading.events, 'entered', { signal: AbortSignal.timeout(5_000) })
  const configured = host.ackWhen(reply => !reply.error)
  host.socket.send(JSON.stringify({ type: 'configure', settings }))
  await entered
  const duplicate = host.ackWhen(reply => !!reply.error?.includes('already being prepared'))
  try {
    host.socket.send(JSON.stringify({ type: 'start' }))
    // The next command on the same socket marks delivery of the overlapping start.
    const marker = host.ackWhen(reply => !!reply.error?.includes('question is closed'))
    host.socket.send(JSON.stringify({ type: 'answer', roundId: '', choice: 0 }))
    await marker
  } finally {
    loading.release()
  }
  assert.deepEqual(await configured, {})
  await duplicate
  const preview = await guest.stateWhen(state => state.available === 12)
  assert.equal(preview.phase, 'lobby')
  assert.deepEqual(preview.settings, settings)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const playing = await guest.stateWhen(state => state.phase === 'question')
  assert.equal(playing.total, 12)
})

test('live API rounds share one deck, restore locked answers and score on the server', async t => {
  let requests = 0
  const TRIVIA_URL = await provider(t, (_, response) => {
    requests++
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify(Array.from({ length: 50 }, (_, i) => ({
      id: String(i), type: 'text_choice', category: 'science', difficulty: 'easy',
      question: { text: `Which value is equal to ${i} plus one?` },
      correctAnswer: String(i + 1),
      incorrectAnswers: [String(i), String(i + 2), String(i + 3)],
    }))))
  })
  const connect = await fixture(t, { TRIVIA_URL, REVEAL_MS: '300' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  assert.match((await host.send({ type: 'start' })).error ?? '', /two online/)
  let guest = await connect(session.code)
  const joined = await guest.send({ type: 'join', name: 'Guest' })
  assert(joined.session)
  assert.match((await guest.send({ type: 'start' })).error ?? '', /host/)
  assert.equal(requests, 0)
  assert.deepEqual(await host.send({ type: 'start' }), {})

  const soloUrl = new URL('/api/solo', host.socket.url)
  soloUrl.protocol = 'http:'
  const response = await fetch(soloUrl)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const solo = await response.json() as { prompt: string }[]
  assert(solo.length > 0)
  const prompts = new Set<string>()
  for (let round = 1; round <= 5; round++) {
    const playing = (state: State) => state.phase === 'question' && state.round === round
    const first = await host.stateWhen(playing)
    const second = await guest.stateWhen(playing)
    assert.deepEqual(first.question, second.question)
    assert.equal(first.deadline, second.deadline)
    assert.equal(first.roundId, second.roundId)
    assert.equal(first.correct, undefined)
    assert(first.question && !('correct' in first.question))
    assert.equal(first.question.source, 'trivia')
    const { prompt, options } = first.question
    assert(!solo.some(card => card.prompt === prompt))
    assert(!prompts.has(prompt))
    prompts.add(prompt)
    const choice = options.indexOf(String(Number(prompt.match(/\d+/)?.[0]) + 1))
    assert(choice >= 0)
    const { roundId } = first
    assert.deepEqual(await guest.send({ type: 'answer', roundId, choice }), {})
    if (round === 1) {
      guest.socket.close()
      await host.stateWhen(state => state.players.some(player => !player.online))
      guest = await connect(session.code)
      assert.deepEqual((await guest.send({ type: 'resume', token: joined.session.token })).session, joined.session)
      const resumed = await guest.stateWhen(playing)
      assert.equal(resumed.choice, choice)
      assert.equal(resumed.deadline, first.deadline)
      assert.deepEqual(resumed.question, first.question)
      assert.match((await guest.send({ type: 'answer', roundId, choice })).error ?? '', /locked/)
    }
    assert.deepEqual(await host.send({ type: 'answer', roundId, choice: (choice + 1) % 4 }), {})
    const reveal = await host.stateWhen(state => state.phase === 'reveal' && state.roundId === roundId)
    assert.equal(reveal.correct, choice)
    assert.equal(reveal.points, 0)
    assert.equal(reveal.players[0].name, 'Guest')
    assert(reveal.players[0].score > round * 100 && reveal.players[0].score <= round * 200)
    assert.equal(reveal.players[1].score, 0)
  }
  await host.stateWhen(state => state.phase === 'finished')
  assert.equal(requests, 1)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const replay = await host.stateWhen(state => state.phase === 'question')
  assert(replay.question && !prompts.has(replay.question.prompt))
  assert.equal(requests, 1)
})

test('a rate-limited provider still starts a synchronized local round', async t => {
  let requests = 0
  const TRIVIA_URL = await provider(t, (_, response) => {
    requests++
    response.writeHead(429).end()
  })
  const connect = await fixture(t, { TRIVIA_URL })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const first = await host.stateWhen(state => state.phase === 'question')
  const second = await guest.stateWhen(state => state.phase === 'question')
  assert.equal(requests, 1)
  assert(first.question && !first.question.source)
  assert.deepEqual(first.question, second.question)
  assert.equal(first.deadline, second.deadline)
})

test('host settings persist across reconnects and local fallback respects filters and count', async t => {
  const connect = await fixture(t)
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const settings = { count: 20, seconds: 30, categories: [], difficulties: [], tags: [] }
  const configure = { type: 'configure', settings } as const
  assert.match((await host.send({ ...configure, settings: { ...settings, seconds: 1 } })).error ?? '', /Invalid/)
  assert.deepEqual(await host.send(configure), {})
  const lobby = await host.stateWhen(state => state.available === 12)
  assert.deepEqual(lobby.settings, settings)
  assert(!lobby.question && !('prepared' in lobby) && !('cards' in lobby))
  assert.match((await host.send({ ...configure, settings: { ...settings, categories: ['science'] } })).error ?? '', /No matching/)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  assert.match((await guest.send(configure)).error ?? '', /host/)
  const replacement = await connect(session.code)
  assert.deepEqual((await replacement.send({ type: 'resume', token: session.token })).session, session)
  const restored = await replacement.stateWhen(state => state.phase === 'lobby')
  assert.deepEqual(restored.settings, settings)
  assert.equal(restored.available, 12)
  assert.deepEqual(await replacement.send({ type: 'start' }), {})
  const first = await replacement.stateWhen(state => state.phase === 'question')
  const second = await guest.stateWhen(state => state.phase === 'question')
  assert.equal(first.total, 12)
  assert.equal(first.duration, 30_000)
  assert.equal(second.duration, first.duration)
  assert.equal(second.deadline, first.deadline)
  assert.deepEqual(second.settings, settings)
  assert.match((await replacement.send(configure)).error ?? '', /running/)
})

test('short filtered rematches require confirmation and keep completed results until start', async t => {
  const events: QuizEvent[] = []
  const received = new EventEmitter()
  const log = console.log
  t.mock.method(console, 'log', (message: unknown, ...args: unknown[]) => {
    if (typeof message !== 'string' || !message.startsWith('{"event":"quiz_')) {
      return log(message, ...args)
    }
    events.push(JSON.parse(message) as QuizEvent)
    received.emit('event')
  })
  // Consecutive numbers put one prompt in each mode's pool.
  const TRIVIA_URL = await provider(t, (_, response) => {
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify([1, 2].map(i => ({
      id: String(i), type: 'text_choice', category: 'science', difficulty: 'easy',
      question: { text: `What is the square of ${i}?` },
      correctAnswer: String(i * i), incorrectAnswers: ['6', '8', '10'],
    }))))
  })
  const connect = await fixture(t, { TRIVIA_URL, REVEAL_MS: '100' }, true)
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  assert.match((await host.send({ type: 'start' })).error ?? '', /two online/)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  const settings = { count: 10, seconds: 60, categories: ['science'], difficulties: ['easy'], tags: [] }
  assert.deepEqual(await host.send({ type: 'configure', settings }), {})
  const preview = await guest.stateWhen(state => state.available === 1)
  assert.deepEqual(preview.settings, settings)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const first = await host.stateWhen(state => state.phase === 'question')
  assert.equal(first.total, 1)
  assert.equal(first.question?.source, 'trivia')
  assert.equal(first.question?.category, 'Science')
  assert.equal(first.duration, 60_000)
  const answer = { type: 'answer', roundId: first.roundId, choice: 0 } as const
  assert.deepEqual(await host.send(answer), {})
  assert.deepEqual(await guest.send(answer), {})
  const result = await guest.stateWhen(state => state.phase === 'finished')
  assert.equal(result.available, undefined)
  assert.match((await host.send({ type: 'start' })).error ?? '', /Start again/)
  const short = await guest.stateWhen(state => state.available === 1)
  assert.equal(short.phase, 'finished')
  assert.deepEqual(short.players, result.players)
  assert.match((await guest.send({ type: 'start' })).error ?? '', /host/)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const replay = await guest.stateWhen(state => state.phase === 'question')
  assert.equal(replay.total, 1)
  assert.notEqual(replay.roundId, first.roundId)
  assert.deepEqual(await host.send({ ...answer, roundId: replay.roundId }), {})
  assert.deepEqual(await guest.send({ ...answer, roundId: replay.roundId }), {})
  await guest.stateWhen(state => state.phase === 'finished')
  assert.deepEqual(await host.send({ type: 'configure', settings: { ...settings, categories: [], difficulties: [] } }), {})
  const prepared = await guest.stateWhen(state => state.available === 10)
  assert.equal(prepared.total, 1)
  assert.equal(prepared.round, 1)

  const signal = AbortSignal.timeout(5_000)
  while (events.length < 10) await once(received, 'event', { signal })
  const requests = events.filter(event => event.event === 'quiz_start_requested')
  assert.equal(requests.length, 4)
  assert.equal(new Set(requests.map(event => event.attemptId)).size, requests.length)
  for (const request of requests) {
    assert.match(request.attemptId, /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/)
  }
  const withoutTiming = events.map(({ durationMs, ...event }) => {
    if (event.event === 'quiz_start_resolved') {
      assert(durationMs !== undefined && Number.isInteger(durationMs) && durationMs >= 0)
    } else {
      assert.equal(durationMs, undefined)
    }
    return event
  })
  const [rejected, firstStart, shortOffer, replayStart] = requests
  const providerDeck = { rounds: 1, deckSource: 'provider' }
  assert.deepEqual(withoutTiming, [
    rejected,
    { ...rejected, event: 'quiz_start_resolved', outcome: 'error' },
    firstStart,
    { ...firstStart, event: 'quiz_start_resolved', outcome: 'started', ...providerDeck },
    { ...firstStart, event: 'quiz_finished', rounds: 1 },
    shortOffer,
    { ...shortOffer, event: 'quiz_start_resolved', outcome: 'shorter_offered', ...providerDeck },
    replayStart,
    { ...replayStart, event: 'quiz_start_resolved', outcome: 'started', ...providerDeck },
    { ...replayStart, event: 'quiz_finished', rounds: 1 },
  ])
  for (const request of requests) {
    assert.deepEqual(Object.keys(request).sort(), ['attemptId', 'event', 'mode'])
    assert.equal(request.mode, 'live')
  }
})

test('Naija works with the external provider disabled, keeps live answers private and honours host filters', async t => {
  const { questions } = await import('./naija-source.ts')
  const { modeFor } = await import('../server/mode.ts')
  const { ngPacks } = await import('../shared/settings.ts')
  const connect = await fixture(t, { REVEAL_MS: '200' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  const settings = { edition: 'ng', categories: ['music'], tags: [], difficulties: ['easy'], seconds: 30, count: 5 } as const
  const config = { ...settings, categories: ['music'], tags: [], difficulties: ['easy'] }
  const byPrompt = new Map(questions.map(entry => [entry.prompt, entry]))
  const solo = new URL('/api/solo', host.socket.url)
  solo.protocol = 'http:'
  for (const pack of Object.keys(ngPacks)) {
    solo.searchParams.set('settings', JSON.stringify({ ...config, pack, categories: [], difficulties: [] }))
    const result = await fetch(solo)
    assert.equal(result.status, 200)
    const batch = await result.json() as { prompt: string; source: string; options: string[]; correct: number }[]
    assert.ok(batch.length >= 5)
    for (const card of batch) {
      assert.equal(modeFor(card.prompt), 'solo')
      assert.equal(card.source, 'naija')
      assert.equal(card.options[card.correct], byPrompt.get(card.prompt)?.answer)
    }
  }
  solo.searchParams.set('settings', JSON.stringify({ ...config, pack: 'unknown' }))
  assert.equal((await fetch(solo)).status, 400)
  assert.match((await guest.send({ type: 'configure', settings: config })).error ?? '', /host/)
  assert.deepEqual(await host.send({ type: 'configure', settings: config }), {})
  const preview = await guest.stateWhen(s => s.settings?.edition === 'ng')
  assert.equal(preview.available, 5)
  assert.equal(preview.question, undefined)
  assert.equal(preview.reference, undefined)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const seen = new Set<string>()
  for (let round = 1; round <= 5; round++) {
    const playing = (s: State) => s.phase === 'question' && s.round === round
    const a = await host.stateWhen(playing)
    const b = await guest.stateWhen(playing)
    assert.deepEqual(a.question, b.question)
    assert.equal(a.deadline, b.deadline)
    assert.equal(a.duration, 30_000)
    assert.equal(a.reference, undefined)
    assert.equal(a.correct, undefined)
    assert.equal(a.explanation, undefined)
    assert.ok(a.question)
    assert.deepEqual(Object.keys(a.question).sort(), ['category', 'options', 'prompt', 'questionId', 'revision', 'source'])
    const row = byPrompt.get(a.question.prompt)!
    assert.equal(modeFor(row.prompt), 'live')
    assert.equal(row.category, 'music')
    assert.equal(row.difficulty, 'easy')
    assert.ok(!seen.has(row.prompt))
    seen.add(row.prompt)
    const choice = a.question.options.indexOf(row.answer)
    assert.ok(choice >= 0)
    const answer = { type: 'answer', roundId: a.roundId, choice } as const
    assert.deepEqual(await host.send(answer), {})
    assert.deepEqual(await guest.send({ ...answer, choice: (choice + 1) % 4 }), {})
    const reveal = await guest.stateWhen(s => s.roundId === a.roundId && s.phase === 'reveal')
    assert.equal(reveal.correct, choice)
    assert.equal(reveal.reference, row.source)
    assert.equal(reveal.explanation, row.explanation)
    const own = await host.stateWhen(s => s.roundId === a.roundId && s.phase === 'reveal')
    assert(own.points && own.points > 100 && own.points <= 200)
    assert.equal(reveal.players[1].score, 0)
    assert.equal(reveal.points, 0)
  }
})

test('spectator host moderates late seats, pauses reveals and reopens with frozen results', async t => {
  const connect = await fixture(t, { QUESTION_MS: '3000', REVEAL_MS: '350' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Screen', spectator: true })
  assert(session)
  const first = await connect(session.code)
  assert((await first.send({ type: 'join', name: 'First', avatar: '🐢' })).session)
  assert.match((await host.send({ type: 'start' })).error ?? '', /two online/)
  const second = await connect(session.code)
  assert((await second.send({ type: 'join', name: 'Second' })).session)
  const rules = { mode: 'teams', goal: 70, suddenDeath: false, revealSeconds: 8 } as const
  assert.match((await second.send({ type: 'rules', rules })).error ?? '', /host/)
  assert.deepEqual(await host.send({ type: 'rules', rules }), {})
  assert.deepEqual(await first.send({ type: 'ready', ready: true }), {})
  const lobby = await host.stateWhen(s => s.players.some(p => p.ready && p.avatar === '🐢'))
  assert.deepEqual(lobby.rules, rules)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const one = await first.stateWhen(s => s.phase === 'question')
  const late = await connect(session.code)
  assert((await late.send({ type: 'join', name: 'Late' })).session)
  const waiting = await late.stateWhen(s => s.players.some(p => p.id === s.me && p.waiting))
  assert.equal(waiting.review, undefined)
  assert.equal(waiting.distribution, undefined)
  assert(!waiting.players.some(p => 'choice' in p || 'token' in p || 'history' in p))
  for (const peer of [late, host]) {
    assert.match((await peer.send({ type: 'answer', roundId: one.roundId, choice: 2 })).error ?? '', /watching/)
  }
  for (let round = 1; round <= one.total; round++) {
    const question = await first.stateWhen(s => s.phase === 'question' && s.round === round)
    const answer = { type: 'answer', roundId: question.roundId } as const
    assert.deepEqual(await first.send({ ...answer, choice: 0 }), {})
    assert.deepEqual(await second.send({ ...answer, choice: 1 }), {})
    if (round > 1) assert.deepEqual(await late.send({ ...answer, choice: 2 }), {})
    const reveal = await host.stateWhen(s => s.phase === 'reveal' && s.round === round)
    assert.deepEqual(reveal.distribution, [1, 1, +(round > 1), 0])
    assert.equal(reveal.teams?.reduce((sum, t) => sum + t.score, 0), reveal.players.reduce((sum, p) => sum + p.score, 0))
    if (round !== 1) continue
    assert.match((await first.send({ type: 'pause' })).error ?? '', /host/)
    assert.deepEqual(await host.send({ type: 'pause' }), {})
    await host.stateWhen(s => s.paused === true && s.deadline === 0)
    await new Promise(resolve => setTimeout(resolve, 450))
    assert.deepEqual(await second.send({ type: 'react', reaction: '🔥' }), {})
    await host.stateWhen(s => s.paused === true && s.players.some(p => p.reaction === '🔥'))
    assert.deepEqual(await host.send({ type: 'continue' }), {})
  }
  const result = await first.stateWhen(s => s.phase === 'finished')
  assert.equal(result.standings?.length, 3)
  assert(result.review?.every(r => r.choice === 0 && r.answer === r.options[r.correct]))
  assert((await second.stateWhen(s => s.phase === 'finished')).review?.every(r => r.choice === 1))
  assert.equal((await late.stateWhen(s => s.phase === 'finished')).review?.[0].status, 'waiting')
  const next = await connect(session.code)
  const queued = await next.send({ type: 'join', name: 'Next' })
  assert(queued.session)
  const after = await next.stateWhen(s => s.phase === 'finished')
  assert.deepEqual(await next.send({ type: 'ready', ready: true }), {})
  await host.stateWhen(s => s.players.some(p => p.id === after.me && p.ready))
  assert.deepEqual(after.standings, result.standings)
  assert(after.players.find(p => p.id === after.me)?.waiting)
  assert.deepEqual(await host.send({ type: 'remove', id: after.me }), {})
  assert.equal((await next.closed).code, 4002)
  const returning = await connect(session.code)
  assert.match((await returning.send({ type: 'resume', token: queued.session.token })).error ?? '', /expired/)
  assert.deepEqual(await second.send({ type: 'leave' }), {})
  const frozen = await host.stateWhen(s => s.phase === 'finished' && s.players.length === 3)
  assert.deepEqual(frozen.standings, result.standings)
  assert.deepEqual(await host.send({ type: 'reopen' }), {})
  const reopened = await late.stateWhen(s => s.phase === 'lobby')
  assert.equal(reopened.code, session.code)
  assert.deepEqual(reopened.rules, rules)
  assert.equal(reopened.review, undefined)
  assert.equal(reopened.standings, undefined)
  assert(reopened.players.every(p => !p.score && !p.ready && !p.waiting))
})

test('a mid-question arrival with enough time scores toward a shared goal', async t => {
  const connect = await fixture(t)
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  await guest.send({ type: 'join', name: 'Guest' })
  const rules = { mode: 'coop', goal: 60, suddenDeath: false, revealSeconds: 15 } as const
  assert.deepEqual(await host.send({ type: 'rules', rules }), {})
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const late = await connect(session.code)
  await late.send({ type: 'join', name: 'Late' })
  const { roundId } = await late.stateWhen(s => s.phase === 'question')
  for (const peer of [host, guest, late]) {
    assert.deepEqual(await peer.send({ type: 'answer', roundId, choice: 0 }), {})
  }
  const reveal = await late.stateWhen(s => s.phase === 'reveal')
  assert.equal(reveal.duration, 15_000)
  assert.deepEqual(reveal.coop, { correct: reveal.correct === 0 ? 3 : 0, attempts: 3, goal: 60 })
  assert(reveal.players.every(p => p.streak === (reveal.correct === 0 ? 1 : 0)))
})

test('sudden death deals at most three distinct extra questions to tied leaders', async t => {
  // A long clock makes both immediate answers round to the same bonus.
  const connect = await fixture(t, { QUESTION_MS: '600000' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  await guest.send({ type: 'join', name: 'Guest' })
  const rules = { mode: 'classic', goal: 70, suddenDeath: true, revealSeconds: 0 } as const
  assert.deepEqual(await host.send({ type: 'rules', rules }), {})
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const prompts = new Set()
  for (let i = 1; i <= 8; i++) {
    const question = await host.stateWhen(s => s.phase === 'question' && s.round === i)
    assert.equal(question.tieBreak, i > 5)
    assert.equal(question.total, Math.max(5, i))
    prompts.add(question.question?.prompt)
    for (const peer of [host, guest]) {
      assert.deepEqual(await peer.send({ type: 'answer', roundId: question.roundId, choice: 1 }), {})
    }
  }
  assert.equal(prompts.size, 8)
  const result = await guest.stateWhen(s => s.phase === 'finished')
  assert.equal(result.review?.length, 8)
  assert.equal(result.standings?.[0].score, result.standings?.[1].score)
})

test('the host can pass control without leaving, including during a paused reveal', async t => {
  const connect = await fixture(t)
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  await guest.send({ type: 'join', name: 'Guest' })
  const state = await guest.stateWhen(s => s.players.length === 2)
  const transfer = { type: 'transfer', id: state.me } as const
  assert.match((await guest.send(transfer)).error ?? '', /Only the host/)
  assert.match((await host.send({ ...transfer, id: state.host })).error ?? '', /another online/)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const { roundId } = await host.stateWhen(s => s.phase === 'question')
  for (const peer of [host, guest]) await peer.send({ type: 'answer', roundId, choice: 0 })
  assert.deepEqual(await host.send({ type: 'pause' }), {})
  assert.deepEqual(await host.send(transfer), {})
  const paused = await guest.stateWhen(s => s.host === s.me && s.paused === true)
  assert.equal(paused.players.filter(p => p.online).length, 2)
  assert.match((await host.send({ type: 'continue' })).error ?? '', /Only the host/)
  assert.deepEqual(await guest.send({ type: 'continue' }), {})
  await host.stateWhen(s => s.phase === 'question' && s.roundId !== roundId)
  host.socket.close()
  await guest.stateWhen(s => s.players.some(p => !p.online))
  assert.match((await guest.send({ ...transfer, id: state.host })).error ?? '', /another online/)
})

test('a paused room survives the normal empty-room timeout, resumes and eventually expires', async t => {
  const connect = await fixture(t, { EMPTY_ROOM_MS: '100', PAUSED_ROOM_MS: '1500' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  const joined = await guest.send({ type: 'join', name: 'Guest' })
  assert(joined.session)
  assert.deepEqual(await host.send({ type: 'start' }), {})
  const { roundId } = await host.stateWhen(s => s.phase === 'question')
  for (const peer of [host, guest]) await peer.send({ type: 'answer', roundId, choice: 0 })
  assert.deepEqual(await host.send({ type: 'pause' }), {})
  assert.deepEqual(await host.send({ type: 'transfer', id: (await guest.stateWhen(s => !!s.paused)).me }), {})
  host.socket.close()
  await guest.stateWhen(s => s.host === s.me && s.paused === true && s.players.some(p => !p.online))
  guest.socket.close()
  // Measure the break from disconnect. The local WebSocket close handshake
  // can outlast this deliberately shortened retention period.
  await new Promise(resolve => setTimeout(resolve, 400))
  const returning = await connect(session.code)
  assert.deepEqual((await returning.send({ type: 'resume', token: joined.session.token })).session, joined.session)
  const restored = await returning.stateWhen(s => s.paused === true)
  assert.equal(restored.roundId, roundId)
  assert.equal(restored.host, restored.me)
  assert.equal(restored.choice, 0)
  assert.equal(restored.players.length, 2)
  await new Promise(resolve => setTimeout(resolve, 1600))
  assert.deepEqual(await returning.send({ type: 'continue' }), {})
  const next = await returning.stateWhen(s => s.phase === 'question')
  assert.equal(next.round, 2)
  await returning.send({ type: 'answer', roundId: next.roundId, choice: 0 })
  await returning.stateWhen(s => s.phase === 'reveal')
  assert.deepEqual(await returning.send({ type: 'pause' }), {})
  returning.socket.close()
  await returning.closed
  await new Promise(resolve => setTimeout(resolve, 1900))
  const expired = await connect(session.code)
  assert.match((await expired.send({ type: 'resume', token: joined.session.token })).error ?? '', /expired/)
})

test('Global previews count the same local and provider cards as Play, without exposing questions', async t => {
  const { defaultSettings } = await import('../shared/settings.ts')
  const { modeFor } = await import('../server/mode.ts')
  const { cardKey, promptId } = await import('../shared/sample.ts')
  const { deck: localLive } = await import('../server/questions.ts')
  const { deck: localSolo } = await import('../shared/questions.ts')
  const prompts = Array.from({ length: 8 }, (_, i) => 'A science question number ' + i)
  let requests = 0
  const TRIVIA_URL = await provider(t, (_, response) => {
    requests++
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(prompts.map(text => ({
      type: 'text_choice', category: 'science', difficulty: 'easy', question: { text },
      correctAnswer: 'Gold', incorrectAnswers: ['Silver', 'Iron', 'Tin'],
    }))))
  })
  const worker = await unstable_dev('server/index.ts', {
    local: true, port: 0, persist: false, logLevel: 'error', vars: { TRIVIA_URL },
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  })
  t.after(() => worker.stop())
  for (const mode of ['live', 'solo'] as const) {
    const settings = defaultSettings(mode === 'live')
    const remote = prompts.filter(p => modeFor(p) === mode).map(promptId)
    const local = (mode === 'live' ? localLive(12) : localSolo(24)).map(cardKey)
    const recent = [local[0], remote[0]]
    for (const categories of [[], ['science'], ['music']]) {
      const query = new URLSearchParams({ mode, settings: JSON.stringify({ ...settings, categories }) })
      const request = { method: 'POST', body: JSON.stringify(recent) }
      const preview = await fetch(`http://${worker.address}:${worker.port}/api/availability?` + query, request)
      assert.equal(preview.status, 200, await preview.clone().text())
      assert.equal(preview.headers.get('cache-control'), 'no-store')
      const total = !categories.length ? remote.length + local.length : categories[0] === 'science' ? remote.length : 0
      const fresh = Math.max(0, total - (categories.length ? 1 : 2))
      assert.deepEqual(await preview.json(), { fresh, total })
      if (mode === 'solo') {
        const play = await fetch(`http://${worker.address}:${worker.port}/api/solo?` + query, request)
        const cards = await play.json() as { questionId: string; source: string }[]
        assert(cards.every(card => card.source === 'trivia'))
        assert.deepEqual(new Set(cards.map(card => card.questionId)), new Set(total ? remote : []))
      }
    }
  }
  assert.equal(requests, 3, 'Both modes and Play reuse each filter cache')
})

test('zero reading time skips reveals after answers, timeout and disconnect while preserving review', async t => {
  const connect = await fixture(t, { QUESTION_MS: '1200', REVEAL_MS: '10000' })
  const host = await connect('new')
  const { session } = await host.send({ type: 'create', name: 'Host' })
  assert(session)
  const guest = await connect(session.code)
  assert((await guest.send({ type: 'join', name: 'Guest' })).session)
  const rules = { mode: 'classic', goal: 70, suddenDeath: false, revealSeconds: 0 } as const
  assert.deepEqual(await host.send({ type: 'rules', rules }), {})
  assert.deepEqual(await host.send({ type: 'start' }), {})
  for (let round = 1; round <= 5; round++) {
    const state = await host.stateWhen(s => s.round === round && s.phase === 'question')
    assert.equal(state.correct, undefined)
    if (round === 2) continue
    const answer = { type: 'answer', roundId: state.roundId, choice: 0 } as const
    assert.deepEqual(await host.send(answer), {})
    if (round < 3) assert.deepEqual(await guest.send(answer), {})
    if (round === 3) guest.socket.close()
  }
  const result = await host.stateWhen(s => s.phase === 'finished')
  assert(result.review)
  assert.deepEqual(result.review.map(r => r.choice), [0, null, 0, 0, 0])
  assert.equal(result.players.find(p => p.id === result.me)?.score,
    result.review.reduce((sum, r) => sum + (r.points ?? 0), 0))
})
