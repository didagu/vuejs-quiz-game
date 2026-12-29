import { DurableObject } from 'cloudflare:workers'
import { getCards, type BankEnv } from './bank.ts'
import { defaultSettings, isFiltered, parseSettings, type QuizSettings } from '../shared/settings.ts'
import { cardKey, mixDeck } from '../shared/sample.ts'
import { deck } from './questions.ts'
import { logQuizEvent } from './telemetry.ts'
import { takeMessage, type MessageWindow } from './limits.ts'
import { quizDeckSource, type QuizEvent } from '../shared/telemetry.ts'
import type { Card, Player, Reply, State } from '../shared/protocol.ts'

const rematchMs = 3_000

interface Member extends Player {
  token: string
  socketId?: string
  choice: number | null
}
interface Room {
  code: string
  host: string
  players: Member[]
  cards: Card[]
  recent?: string[]
  settings?: QuizSettings
  prepared?: { cards: Card[]; recent: string[] }
  phase: State['phase']
  attemptId?: string
  round: number
  roundId: string
  deadline: number
  expiresAt: number
}
interface Connection { id: string; code: string; create: boolean; window?: MessageWindow }
interface Timing extends BankEnv { QUESTION_MS?: string; REVEAL_MS?: string; EMPTY_ROOM_MS?: string }
type Message = Record<string, unknown>

function parse(raw: string | ArrayBuffer): Message {
  if (typeof raw === 'string' && raw.length <= 4096) {
    try {
      const data = JSON.parse(raw)
      if (data && typeof data === 'object') return data
    } catch { /* Invalid messages receive an error acknowledgement. */ }
  }
  return {}
}

function allAnswered(room: Room) {
  const online = room.players.filter(p => p.online)
  return online.length > 0 && online.every(p => p.answered)
}

export class QuizRoom extends DurableObject<Timing> {
  private preparing?: Promise<void>

  private questionMs(room: Room) {
    return Number(this.env.QUESTION_MS) || (room.settings ?? defaultSettings(true)).seconds * 1000
  }
  private get revealMs() { return Number(this.env.REVEAL_MS) || 4_000 }

  fetch(request: Request) {
    const code = request.headers.get('X-Quiz-Code')
    if (!code || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 })
    }
    const [client, server] = Object.values(new WebSocketPair())
    const connection: Connection = {
      code, id: crypto.randomUUID(), create: request.headers.get('X-Quiz-Create') === '1',
    }
    this.ctx.acceptWebSocket(server, [connection.id])
    server.serializeAttachment(connection)
    return new Response(null, { status: 101, webSocket: client })
  }

  private begin(room: Room) {
    if (room.round === room.cards.length) {
      room.phase = 'finished'
      room.deadline = 0
      return
    }
    room.round++
    room.roundId = crypto.randomUUID()
    room.phase = 'question'
    room.deadline = Date.now() + this.questionMs(room)
    for (const player of room.players) {
      player.choice = null
      player.answered = false
    }
  }

  private reveal(room: Room) {
    const card = room.cards[room.round - 1]
    for (const player of room.players) {
      if (player.choice === card.correct) player.score += 100
    }
    room.phase = 'reveal'
    room.deadline = Date.now() + this.revealMs
  }

  private load(reconcile = false) {
    const room = this.ctx.storage.kv.get<Room>('room')
    if (!room || (room.expiresAt && room.expiresAt <= Date.now())) return
    if (!reconcile) return room
    // A runtime restart can drop connections without delivering close events.
    // Hibernating sockets, in contrast, remain discoverable through their tags.
    for (const member of room.players) {
      if (member.socketId && !this.ctx.getWebSockets(member.socketId).length) {
        member.online = false
        delete member.socketId
      }
    }
    return room
  }

  private advance(room: Room) {
    if (!room.deadline || Date.now() < room.deadline) return false
    if (room.phase === 'question') this.reveal(room)
    else this.begin(room)
    return true
  }

  private save(room?: Room) {
    const storage = this.ctx.storage
    // Consume the attempt with the persisted finish so later room activity cannot log it twice.
    const finishedAttempt = room?.phase === 'finished' ? room.attemptId : undefined
    if (room && finishedAttempt) delete room.attemptId
    if (room?.players.length) storage.kv.put('room', room)
    else storage.kv.delete('room')
    if (room && finishedAttempt) {
      logQuizEvent({ event: 'quiz_finished', attemptId: finishedAttempt, mode: 'live', rounds: room.cards.length })
    }
    if (!room?.players.length) return storage.deleteAlarm()
    const next = Math.min(room.deadline || Infinity, room.expiresAt || Infinity)
    return Number.isFinite(next) ? storage.setAlarm(next) : storage.deleteAlarm()
  }

  alarm() {
    const room = this.load()
    const advanced = room && this.advance(room)
    const saved = this.save(room)
    if (room && advanced) this.publish(room)
    return saved
  }

  private detach(room: Room, member: Member, leave: boolean) {
    member.online = false
    delete member.socketId
    if (leave) room.players = room.players.filter(p => p !== member)
    const next = room.players.find(p => p.online)
    if (!next) room.expiresAt = Date.now() + (Number(this.env.EMPTY_ROOM_MS) || 300_000)
    else if (member.id === room.host) room.host = next.id
    if (room.phase === 'question' && allAnswered(room)) this.reveal(room)
  }

  webSocketClose(ws: WebSocket) {
    const room = this.load()
    const member = room?.players.find(p => p.socketId === ws.deserializeAttachment().id)
    if (!room || !member) return
    this.advance(room)
    this.detach(room, member, false)
    const saved = this.save(room)
    this.publish(room)
    return saved
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws)
  }

  private handle(room: Room, socket: Connection, data: Message): Reply {
    let member = room.players.find(p => p.socketId === socket.id)
    if (data.type === 'join' || data.type === 'create' || data.type === 'resume') {
      if (member) return { error: 'Leave your current room first.' }
      if (data.type === 'resume') {
        member = room.players.find(p => p.token === data.token)
        if (!member) return { error: 'This room session has expired.' }
        if (member.socketId) {
          for (const previous of this.ctx.getWebSockets(member.socketId)) {
            previous.close(4001, 'Session resumed elsewhere')
          }
        }
      } else {
        const name = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g, ' ').slice(0, 24) : ''
        if (!name) return { error: 'Enter a display name.' }
        if (room.phase !== 'lobby') return { error: 'This room already started. Ask the host for a new room.' }
        if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
          return { error: 'That name is taken. Try a different one.' }
        }
        if (room.players.length >= 12) return { error: 'This room is full.' }
        member = {
          id: crypto.randomUUID(), token: crypto.randomUUID(), name,
          online: true, score: 0, answered: false, choice: null,
        }
        room.players.push(member)
      }
      room.expiresAt = 0
      member.online = true
      member.socketId = socket.id
      if (!room.players.some(p => p.id === room.host && p.online)) room.host = member.id
      return { session: { code: room.code, token: member.token } }
    }
    if (!member) return { error: 'Join the room first.' }
    switch (data.type) {
      case 'leave':
        this.detach(room, member, true)
        return {}
      case 'answer': {
        if (room.phase !== 'question' || data.roundId !== room.roundId) return { error: 'This question is closed.' }
        if (member.answered) return { error: 'Your answer is already locked.' }
        const choice = data.choice
        const card = room.cards[room.round - 1]
        if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= card.options.length) {
          return { error: 'Choose one of the answers.' }
        }
        member.choice = choice
        member.answered = true
        if (allAnswered(room)) this.reveal(room)
        return {}
      }
      default: return { error: 'Invalid message.' }
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const socket: Connection = ws.deserializeAttachment()
    if (!takeMessage(socket, Date.now())) {
      ws.close(1008, 'Too many messages. Please reconnect.')
      return
    }
    ws.serializeAttachment(socket)
    const data = parse(raw)
    const ack = (reply: Reply) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ack', ...reply }))
    }
    let room = this.load(data.type === 'resume' || data.type === 'join')
    if (data.type === 'create') {
      if (!socket.create || room) return ack({ error: 'Room unavailable. Please try again.' })
      room = {
        code: socket.code, host: '', players: [], cards: [], phase: 'lobby',
        round: 0, roundId: '', deadline: 0, expiresAt: 0,
      }
    }
    if (!room) return ack({ error: data.type === 'resume'
      ? 'This room session has expired.' : 'Room not found. Check the code and try again.' })
    const advanced = this.advance(room)
    const finish = (current: Room, reply: Reply, changed = advanced) => {
      if (reply.error && !changed) return ack(reply)
      const saved = this.save(current)
      ack(reply)
      this.publish(current)
      return saved
    }
    const configuring = data.type === 'configure'
    if (!configuring && data.type !== 'start') return finish(room, this.handle(room, socket, data))

    const member = room.players.find(p => p.socketId === socket.id)
    if (!member) return finish(room, { error: 'Join the room first.' })
    if (room.host !== member.id) return finish(room, { error: 'Only the host can configure or start the game.' })

    const attempt = configuring ? undefined : { attemptId: crypto.randomUUID(), mode: 'live' } as const
    const requestedAt = Date.now()
    if (attempt) logQuizEvent({ event: 'quiz_start_requested', ...attempt })
    let outcome: NonNullable<QuizEvent['outcome']> = 'error'
    let resolvedCards: Card[] | undefined
    try {
      if (room.phase !== 'lobby' && room.phase !== 'finished') return finish(room, { error: 'The game is running.' })
      if (this.preparing) {
        await this.preparing
        return ack({ error: 'A quiz is already being prepared. Try again.' })
      }
      if (!configuring && room.players.filter(p => p.online).length < 2) {
        return finish(room, { error: 'At least two online players are needed.' })
      }
      const settings = configuring ? parseSettings(data.settings, true) : room.settings ?? defaultSettings(true)
      if (!settings) return finish(room, { error: 'Invalid game settings.' })

      if (attempt && room.prepared) {
        this.startPrepared(room, room.prepared, attempt.attemptId)
        await finish(room, {})
        resolvedCards = room.cards
        outcome = 'started'
        return
      }

      if (advanced) {
        const saved = this.save(room)
        this.publish(room)
        this.ctx.waitUntil(saved)
      }
      // Other room events can proceed while the question bank responds. Only the
      // same host seat and socket may commit the result to the same game state.
      this.preparing = getCards(this.env, 'live', settings).then(async remote => {
        const current = this.load(true)
        if (!current || current.host !== member.id || ws.readyState !== WebSocket.OPEN ||
            !current.players.some(p => p.id === member.id && p.socketId === socket.id && p.online)) {
          return ack({ error: 'The host changed while preparing the quiz. Try again.' })
        }
        if (current.phase !== room.phase || current.roundId !== room.roundId) {
          return ack({ error: 'The game changed while preparing the quiz. Try again.' })
        }
        if (!configuring && current.players.filter(p => p.online).length < 2) {
          return ack({ error: 'At least two online players are needed.' })
        }
        // Previewing different filters must not consume the room's history.
        const recent = [...(current.recent ?? current.cards.map(cardKey))]
        const cards = mixDeck(remote, isFiltered(settings) ? [] : deck(12), settings.count, recent)
        if (!cards.length) {
          outcome = 'no_matches'
          return ack({ error: 'No matching questions available. Try broader filters.' })
        }
        current.settings = settings
        current.prepared = { cards, recent }
        if (!attempt) return finish(current, {})
        if (cards.length < settings.count) {
          await finish(current, { error: `Only ${cards.length} available. Start again to play this shorter game.` }, true)
          outcome = 'shorter_offered'
        } else {
          this.startPrepared(current, current.prepared, attempt.attemptId)
          await finish(current, {})
          outcome = 'started'
        }
        resolvedCards = cards
      }).finally(() => {
        this.preparing = undefined
      })
      await this.preparing
    } finally {
      if (attempt) {
        logQuizEvent({
          event: 'quiz_start_resolved', ...attempt, outcome, durationMs: Date.now() - requestedAt,
          rounds: resolvedCards?.length,
          deckSource: resolvedCards ? quizDeckSource(resolvedCards) : undefined,
        })
      }
    }
  }

  private startPrepared(room: Room, prepared: NonNullable<Room['prepared']>, attemptId: string) {
    room.attemptId = attemptId
    room.cards = prepared.cards
    room.recent = prepared.recent
    delete room.prepared
    room.round = 0
    for (const player of room.players) {
      player.score = 0
      player.choice = null
      player.answered = false
    }
    if (room.phase === 'finished') {
      room.phase = 'countdown'
      room.roundId = ''
      room.deadline = Date.now() + rematchMs
    } else this.begin(room)
  }

  private publish(room: Room) {
    const card = room.cards[room.round - 1]
    const players = room.players
      .map(({ id, name, score, online, answered }) => ({ id, name, score, online, answered }))
      .sort((a, b) => b.score - a.score)
    // Keep the completed deck available across reconnects and settings previews.
    const review = room.phase === 'finished' ? room.cards.map(card => ({
      prompt: card.prompt, flag: card.flag, answer: card.options[card.correct],
      explanation: card.explanation, reference: card.reference,
    })) : undefined
    const revealed = room.phase === 'reveal'
    const active = room.phase === 'question'
    const settings = room.settings ?? defaultSettings(true)
    for (const member of room.players) {
      if (!member.socketId) continue
      const state: State = {
        code: room.code, host: room.host, me: member.id, players, review,
        phase: room.phase, round: room.round, roundId: room.roundId,
        total: room.phase === 'lobby' ? settings.count : room.cards.length,
        settings, available: room.prepared?.cards.length,
        question: active || revealed ? {
          category: card.category, prompt: card.prompt, options: card.options, source: card.source, flag: card.flag,
        } : undefined,
        choice: member.choice,
        correct: revealed ? card.correct : undefined,
        reference: revealed ? card.reference : undefined,
        explanation: revealed ? card.explanation : undefined,
        deadline: room.deadline, now: Date.now(),
        duration: active ? this.questionMs(room) : revealed ? this.revealMs : room.phase === 'countdown' ? rematchMs : 0,
      }
      for (const ws of this.ctx.getWebSockets(member.socketId)) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'state', state }))
      }
    }
  }
}
