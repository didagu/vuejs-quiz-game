import { speedBonus } from '../shared/scoring.ts'
import { isCell } from '../shared/nearby.ts'
import type { NearbyEnv } from './nearby.ts'
import { DurableObject } from 'cloudflare:workers'
import { getCards, type BankEnv } from './bank.ts'
import { defaultSettings, isFiltered, parseSettings } from '../shared/settings.ts'
import { cardKey, mixDeck } from '../shared/sample.ts'
import { deck } from './questions.ts'
import { logQuizEvent } from './telemetry.ts'
import { takeMessage, type MessageWindow } from './limits.ts'
import { quizDeckSource, type QuizEvent } from '../shared/telemetry.ts'
import { avatars, reactions, defaultRules, type Card, type Reply, type State } from '../shared/protocol.ts'
import {
  assignHostIfDue, balanceTeam, canStart, earlyRevealAt, eligible, extendTie, handoffAt, onlinePlayers, parseRules,
  personalReview, performanceAwards, recentlyPlaying, roundPoints,
  publicPlayers, resetScores, scoreRound, validProfile, type Room, type Member,
} from './room-play.ts'

const rematchMs = 3_000
const reconnectMs = 90_000
const pausedRoomMs = 24 * 60 * 60 * 1000

interface Connection { id: string; code: string; create: boolean; window?: MessageWindow }
interface Timing extends BankEnv, NearbyEnv { QUESTION_MS?: string; REVEAL_MS?: string; EMPTY_ROOM_MS?: string; PAUSED_ROOM_MS?: string }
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

export class QuizRoom extends DurableObject<Timing> {
  private preparing?: Promise<void>

  private questionMs(room: Room) {
    return Number(this.env.QUESTION_MS) || (room.settings ?? defaultSettings(true)).seconds * 1000
  }
  private revealMs(room: Room) {
    return Number(this.env.REVEAL_MS) || (room.rules ?? defaultRules).revealSeconds * 1000
  }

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
    room.paused = false
    if (room.round === room.cards.length && !extendTie(room)) {
      const played = new Set(room.players.filter(p => p.history?.some(c => c !== 'waiting')).map(p => p.id))
      room.standings = publicPlayers(room).filter(p => played.has(p.id))
      room.awards = performanceAwards(room)
      delete room.reserves
      room.phase = 'finished'
      room.deadline = 0
      return
    }
    room.round++
    room.roundId = crypto.randomUUID()
    room.phase = 'question'
    room.deadline = Date.now() + this.questionMs(room)
    for (const player of room.players) {
      // Reserve time after a refresh during a reveal or countdown, but only
      // count an attempt once the player has connected to this question.
      const excluded = !!room.finalists && !room.finalists.includes(player.id)
      player.rejoining = !excluded && !player.online && recentlyPlaying(player)
      player.waiting = excluded || !player.online
      delete player.reaction
      player.choice = null
      player.answered = false
    }
  }

  private reveal(room: Room) {
    scoreRound(room)
    if (room.rules?.revealSeconds === 0) return this.begin(room)
    room.phase = 'reveal'
    room.deadline = Date.now() + this.revealMs(room)
  }

  private load(reconcile = false) {
    const room = this.ctx.storage.kv.get<Room>('room')
    if (!room || (room.expiresAt && room.expiresAt <= Date.now())) return
    if (!reconcile) return room
    // A runtime restart can drop connections without delivering close events.
    // Hibernating sockets, in contrast, remain discoverable through their tags.
    for (const member of room.players) {
      if (member.socketId && !this.ctx.getWebSockets(member.socketId).length) {
        member.offlineAt = Date.now()
        member.online = false
        delete member.socketId
      }
    }
    return room
  }

  private advance(room: Room) {
    const transferred = assignHostIfDue(room)
    if (!room.deadline || Date.now() < Math.min(room.deadline, earlyRevealAt(room))) return transferred
    if (room.phase === 'question') this.reveal(room)
    else this.begin(room)
    return true
  }

  private save(room?: Room) {
    const storage = this.ctx.storage
    // Consent belongs to the current host connection, never a successor.
    // Only the short-lived directory entry contains the approximate location.
    if (room?.listing && (room.phase !== 'lobby' || room.players.length >= 12 ||
        !room.players.some(p => p.id === room.host && p.online && p.socketId === room.listing?.socketId))) {
      delete room.listing
      this.ctx.waitUntil(this.env.NEARBY.getByName('directory').update(room.code, null).catch(() => {
        // Directory entries also expire independently if removal fails.
      }))
    }
    // Consume the attempt with the persisted finish so later room activity cannot log it twice.
    const finishedAttempt = room?.phase === 'finished' ? room.attemptId : undefined
    if (room && finishedAttempt) delete room.attemptId
    if (room?.players.length) storage.kv.put('room', room)
    else storage.kv.delete('room')
    if (room && finishedAttempt) {
      logQuizEvent({ event: 'quiz_finished', attemptId: finishedAttempt, mode: 'live', rounds: room.cards.length })
    }
    if (!room?.players.length) return storage.deleteAlarm()
    const next = Math.min(room.deadline || Infinity, room.expiresAt || Infinity, room.listing?.until ?? Infinity,
      handoffAt(room), earlyRevealAt(room))
    return Number.isFinite(next) ? storage.setAlarm(next) : storage.deleteAlarm()
  }

  alarm() {
    const room = this.load()
    const advanced = room && this.advance(room)
    const expired = room?.listing && room.listing.until <= Date.now()
    if (room && expired) delete room.listing
    const saved = this.save(room)
    if (room && (advanced || expired)) this.publish(room)
    return saved
  }

  private detach(room: Room, member: Member, leave: boolean) {
    member.offlineAt = Date.now()
    member.online = false
    delete member.socketId
    if (leave) room.players = room.players.filter(p => p !== member)
    if (!room.players.some(p => p.online)) {
      // Preserve paused seats and review when every phone sleeps.
      const grace = room.paused ? Number(this.env.PAUSED_ROOM_MS) || pausedRoomMs
        : Number(this.env.EMPTY_ROOM_MS) || 300_000
      room.expiresAt = Date.now() + grace
    }
    this.advance(room)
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
        if (!validProfile(data)) return { error: 'Invalid player profile.' }
        // Give dropped connections time to reclaim a seat before recycling it.
        if (!room.paused) {
          room.players = room.players.filter(p => p.online || !p.offlineAt || Date.now() - p.offlineAt < reconnectMs)
        }
        if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
          return { error: 'That name is taken. Try a different one.' }
        }
        if (room.players.length >= 12) return { error: 'This room is full.' }
        member = {
          id: crypto.randomUUID(), token: crypto.randomUUID(), name,
          online: true, score: 0, answered: false, choice: null, streak: 0,
          avatar: typeof data.avatar === 'string' ? data.avatar
            : avatars.find(icon => !room.players.some(p => p.avatar === icon)),
          spectator: data.spectator === true, ready: false,
          waiting: room.phase === 'finished' || room.phase === 'reveal' || !!room.finalists ||
            (room.phase === 'question' && room.deadline - Date.now() < 5_000),
          history: Array(room.round).fill('waiting'),
        }
        member.team = balanceTeam(room, member)
        room.players.push(member)
      }
      room.expiresAt = 0
      delete member.offlineAt
      if (room.phase === 'countdown') member.waiting = false
      // The late-join cutoff only applies to newcomers. A player who sat
      // out the start of this round may still reclaim their place.
      if (room.phase === 'question' && !member.spectator && (!room.finalists || room.finalists.includes(member.id)) &&
          (member.rejoining || room.deadline - Date.now() >= 5_000 || member.history?.some(c => c !== 'waiting'))) {
        member.waiting = false
      }
      delete member.rejoining
      member.online = true
      member.socketId = socket.id
      assignHostIfDue(room)
      return { session: { code: room.code, token: member.token } }
    }
    if (!member) return { error: 'Join the room first.' }
    const host = room.host === member.id
    const hostOnly = { error: 'Only the host can do that.' }
    switch (data.type) {
      case 'transfer': {
        if (!host) return hostOnly
        const target = room.players.find(p => p.id === data.id)
        if (!target?.online || target === member) return { error: 'Choose another online player.' }
        room.host = target.id
        return {}
      }
      case 'remove': {
        if (!host) return hostOnly
        const target = room.players.find(p => p.id === data.id)
        if (!target || target === member) return { error: 'Select another player.' }
        if (target.socketId) {
          for (const ws of this.ctx.getWebSockets(target.socketId)) ws.close(4002, 'Removed by host')
        }
        this.detach(room, target, true)
        return {}
      }
      case 'pause':
      case 'continue':
        if (!host) return hostOnly
        if (room.phase !== 'reveal') return { error: 'Pause between questions.' }
        if (data.type === 'continue') {
          if (!room.paused) return { error: 'The game is running.' }
          this.begin(room)
        } else {
          room.paused = true
          room.deadline = 0
        }
        return {}
      case 'reopen':
        if (!host) return hostOnly
        if (room.phase !== 'finished') return { error: 'Finish the game first.' }
        room.phase = 'lobby'
        room.roundId = ''
        room.round = 0
        room.cards = []
        resetScores(room)
        return {}
      case 'rules': {
        if (!host) return hostOnly
        if (room.phase !== 'lobby') return { error: 'Change rules in the lobby.' }
        const rules = parseRules(data.rules)
        if (!rules) return { error: 'Invalid room rules.' }
        room.rules = rules
        resetScores(room)
        return {}
      }
      case 'profile':
        if (room.phase !== 'lobby' || !validProfile(data)) return { error: 'Choose a valid profile in the lobby.' }
        if (typeof data.avatar === 'string') member.avatar = data.avatar
        if (typeof data.spectator === 'boolean') member.spectator = data.spectator
        if (data.team === 'Blue' || data.team === 'Gold') member.team = data.team
        member.ready = false
        return {}
      case 'ready':
        if (!['lobby', 'finished'].includes(room.phase) || typeof data.ready !== 'boolean' || member.spectator) {
          return { error: 'Mark ready before the next game.' }
        }
        member.ready = data.ready
        return {}
      case 'react':
        if (typeof data.reaction !== 'string' || !reactions.includes(data.reaction) ||
            Date.now() - (member.reactedAt ?? 0) < 1000) return { error: 'Try another reaction in a moment.' }
        member.reactedAt = Date.now()
        member.reaction = data.reaction
        return {}
      case 'leave':
        this.detach(room, member, true)
        return {}
      case 'answer': {
        if (room.phase !== 'question' || data.roundId !== room.roundId) return { error: 'This question is closed.' }
        if (!eligible(member)) return { error: 'You are watching this question.' }
        if (member.answered) return { error: 'Your answer is already locked.' }
        const choice = data.choice
        const card = room.cards[room.round - 1]
        if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= card.options.length) {
          return { error: 'Choose one of the answers.' }
        }
        member.choice = choice
        member.bonus ??= []
        member.bonus[room.round - 1] = speedBonus(room.deadline - Date.now(), this.questionMs(room))
        member.answered = true
        this.advance(room)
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
        rules: defaultRules, round: 0, roundId: '', deadline: 0, expiresAt: 0,
      }
    }
    if (!room) return ack({ error: data.type === 'resume'
      ? 'This room session has expired.' : 'Room not found. Check the code and try again.' })
    const advanced = this.advance(room)
    const finish = (current: Room, reply: Reply, changed = advanced) => {
      if (reply.error && !changed) return ack(reply)
      if (!current.secondJoined && onlinePlayers(current).length >= 2) {
        current.secondJoined = true
        console.log(JSON.stringify({ event: 'room_second_player' }))
      }
      const saved = this.save(current)
      ack(reply)
      this.publish(current)
      return saved
    }
    if (data.type === 'nearby') {
      const host = room.players.find(p => p.id === room.host && p.socketId === socket.id && p.online)
      if (!host) return finish(room, { error: 'Only the host can share a room nearby.' })
      if (data.cell !== null && !isCell(data.cell)) return finish(room, { error: 'Invalid location.' })
      if (data.cell && (room.phase !== 'lobby' || room.players.length >= 12)) {
        return finish(room, { error: 'Only open lobbies can be listed nearby.' })
      }
      const cell = data.cell
      // Serialize opt-in with starts, disconnects and host changes. A late
      // response must never restore an old room snapshot or relist a game.
      return this.ctx.blockConcurrencyWhile(async () => {
        try {
          await this.env.NEARBY.getByName('directory').update(room.code, cell ? { cell, host: host.name } : null)
        } catch {
          return ack({ error: 'Nearby sharing is unavailable. Listings expire within 90 seconds.' })
        }
        room.listing = cell ? { socketId: socket.id, until: Date.now() + 90_000 } : undefined
        return finish(room, {})
      })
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
      const blocked = !configuring && canStart(room)
      if (blocked) return finish(room, { error: blocked })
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
      // Request the extra world-mix countries in one pass so reserves never
      // repeat a country in a different format, even after a rules change.
      const poolSettings = settings.edition === 'geo' && (!settings.pack || settings.pack === 'world')
        ? { ...settings, count: settings.count + 3 } : settings
      this.preparing = getCards(this.env, 'live', poolSettings, room.recent ?? room.cards.map(cardKey)).then(async remote => {
        const current = this.load(true)
        if (!current || current.host !== member.id || ws.readyState !== WebSocket.OPEN ||
            !current.players.some(p => p.id === member.id && p.socketId === socket.id && p.online)) {
          return ack({ error: 'The host changed while preparing the quiz. Try again.' })
        }
        if (current.phase !== room.phase || current.roundId !== room.roundId) {
          return ack({ error: 'The game changed while preparing the quiz. Try again.' })
        }
        const blocked = !configuring && canStart(current)
        if (blocked) return ack({ error: blocked })
        // Previewing different filters must not consume the room's history.
        const recent = [...(current.recent ?? current.cards.map(cardKey))]
        const local = isFiltered(settings) ? [] : deck(12)
        const cards = mixDeck(remote, local, settings.count, recent, settings.freshOnly)
        if (!cards.length) {
          outcome = 'no_matches'
          return ack({ error: settings.freshOnly && (remote.length || local.length)
            ? 'No fresh questions left. Turn off Fresh only or change the filters.'
            : 'No matching questions available. Try broader filters.' })
        }
        current.settings = settings
        const used = new Set(cards.map(cardKey))
        const reserves = mixDeck(remote.filter(c => !used.has(cardKey(c))), local.filter(c => !used.has(cardKey(c))), 3, [...recent], settings.freshOnly)
        current.prepared = { cards, recent, reserves }
        if (configuring || current.phase === 'lobby') for (const p of current.players) p.ready = false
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
    const seen = new Set(room.recent ?? [])
    console.log(JSON.stringify({
      event: 'room_game', edition: room.settings?.edition ?? 'global', pack: room.settings?.pack,
      rematch: !!room.games, players: onlinePlayers(room).length,
      repeats: prepared.cards.filter(c => seen.has(cardKey(c))).length, rounds: prepared.cards.length,
    }))
    room.games = (room.games ?? 0) + 1
    room.reserves = prepared.reserves
    room.cards = prepared.cards
    room.recent = prepared.recent
    delete room.prepared
    room.round = 0
    resetScores(room)
    // Seats already offline at game start are not playing in this game yet.
    for (const player of room.players) player.waiting = !player.online
    if (room.phase === 'finished') {
      room.phase = 'countdown'
      room.roundId = ''
      room.deadline = Date.now() + rematchMs
    } else this.begin(room)
  }

  private publish(room: Room) {
    const card = room.cards[room.round - 1]
    const players = publicPlayers(room)
    const revealed = room.phase === 'reveal'
    const distribution = revealed ? room.distribution : undefined
    const active = room.phase === 'question'
    const settings = room.settings ?? defaultSettings(true)
    for (const member of room.players) {
      if (!member.socketId) continue
      const state: State = {
        code: room.code, host: room.host, me: member.id, players,
        nearby: !!room.listing && room.listing.until > Date.now(),
        recent: member.id === room.host && ['lobby', 'finished'].includes(room.phase) ? room.recent : undefined,
        review: room.phase === 'finished' ? personalReview(room, member) : undefined,
        rules: room.rules ?? defaultRules, standings: room.standings, awards: room.awards, paused: room.paused,
        teams: room.teams, coop: room.coop, tieBreak: !!room.finalists, distribution,
        phase: room.phase, round: room.round, roundId: room.roundId,
        total: room.phase === 'lobby' ? settings.count : room.cards.length,
        settings, available: room.prepared?.cards.length,
        question: active || revealed ? {
          questionId: card.questionId, revision: card.revision,
          category: card.category, prompt: card.prompt, options: card.options, source: card.source, flag: card.flag,
        } : undefined,
        choice: member.choice,
        points: revealed ? roundPoints(room, member, room.round - 1) : undefined,
        correct: revealed ? card.correct : undefined,
        reference: revealed ? card.reference : undefined,
        explanation: revealed ? card.explanation : undefined,
        deadline: room.deadline, now: Date.now(),
        duration: active ? this.questionMs(room) : revealed ? this.revealMs(room) : room.phase === 'countdown' ? rematchMs : 0,
      }
      for (const ws of this.ctx.getWebSockets(member.socketId)) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'state', state }))
      }
    }
  }
}
