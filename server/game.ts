import { randomInt, randomUUID } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { performance } from 'node:perf_hooks'
import { Server, type Socket } from 'socket.io'
import { deck } from './questions.ts'
import type { Card, ClientEvents, Player, ServerEvents, State } from '../shared/protocol.ts'

interface Member extends Player {
  token: string
  socketId?: string
  choice: number | null
}

interface Room {
  code: string
  host: string
  players: Map<string, Member>
  cards: Card[]
  phase: State['phase']
  round: number
  roundId: string
  deadline: number
  expiresAt: number
  timer?: ReturnType<typeof setTimeout>
  cleanup?: ReturnType<typeof setTimeout>
}

interface SocketData {
  room?: Room
  member?: Member
}

interface Options {
  questionMs?: number
  revealMs?: number
  emptyRoomMs?: number
}

type GameSocket = Socket<ClientEvents, ServerEvents, Record<never, never>, SocketData>

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const roundCount = 5
const maxPlayers = 12
const maxRooms = 200

// Keep deadlines comparable with wall-clock timestamps without depending on clock adjustments.
const now = () => performance.timeOrigin + performance.now()

function textValue(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : ''
}

function roomCode(value: unknown) {
  return typeof value === 'string' ? value.trim().toUpperCase() : ''
}

export function attachGame(httpServer: HttpServer, {
  questionMs = 15_000,
  revealMs = 4_000,
  emptyRoomMs = 5 * 60_000,
}: Options = {}) {
  const io = new Server<ClientEvents, ServerEvents, Record<never, never>, SocketData>(httpServer, {
    transports: ['websocket'],
    maxHttpBufferSize: 4096,
  })
  const rooms = new Map<string, Room>()

  function publish(room: Room) {
    const card = room.cards[room.round - 1]
    const players = [...room.players.values()]
      .map(({ id, name, score, online, answered }) => ({ id, name, score, online, answered }))
      .sort((a, b) => b.score - a.score)
    const question = card && { category: card.category, prompt: card.prompt, options: card.options }
    const revealed = room.phase === 'reveal'
    const questionActive = room.phase === 'question'
    const timestamp = now()
    for (const member of room.players.values()) {
      if (!member.socketId) continue
      io.sockets.sockets.get(member.socketId)?.emit('state', {
        code: room.code,
        host: room.host,
        me: member.id,
        players,
        phase: room.phase,
        round: room.round,
        total: roundCount,
        roundId: room.roundId,
        question: questionActive || revealed ? question : undefined,
        choice: member.choice,
        correct: revealed ? card.correct : undefined,
        explanation: revealed ? card.explanation : undefined,
        deadline: room.deadline,
        now: timestamp,
        duration: questionActive ? questionMs : revealed ? revealMs : 0,
      })
    }
  }

  function schedule(room: Room, duration: number, advance: (room: Room) => void) {
    clearTimeout(room.timer)
    room.deadline = now() + duration
    function tick() {
      const remaining = room.deadline - now()
      if (remaining > 0) {
        room.timer = setTimeout(tick, Math.ceil(remaining))
      } else {
        advance(room)
      }
    }
    room.timer = setTimeout(tick, duration)
  }

  function beginRound(room: Room) {
    if (room.round === room.cards.length) {
      room.phase = 'finished'
      room.deadline = 0
    } else {
      room.round++
      room.roundId = randomUUID()
      room.phase = 'question'
      for (const member of room.players.values()) {
        member.choice = null
        member.answered = false
      }
      schedule(room, questionMs, reveal)
    }
    publish(room)
  }

  function allOnlinePlayersAnswered(room: Room) {
    const online = [...room.players.values()].filter(player => player.online)
    return online.length > 0 && online.every(player => player.answered)
  }

  function reveal(room: Room) {
    const card = room.cards[room.round - 1]
    for (const member of room.players.values()) {
      if (member.choice === card.correct) member.score += 100
    }
    room.phase = 'reveal'
    schedule(room, revealMs, beginRound)
    publish(room)
  }

  function dropRoom(room: Room) {
    clearTimeout(room.timer)
    clearTimeout(room.cleanup)
    rooms.delete(room.code)
  }

  function detach(socket: GameSocket, leave: boolean) {
    const { room, member } = socket.data
    if (!room || !member || member.socketId !== socket.id) return
    socket.data = {}
    member.socketId = undefined
    member.online = false
    if (leave) room.players.delete(member.id)
    const nextHost = [...room.players.values()].find(candidate => candidate.online)
    if (room.host === member.id && nextHost) room.host = nextHost.id
    if (!room.players.size) {
      dropRoom(room)
      return
    }
    if (!nextHost) {
      room.expiresAt = now() + emptyRoomMs
      room.cleanup = setTimeout(() => dropRoom(room), emptyRoomMs)
    }
    if (room.phase === 'question' && allOnlinePlayersAnswered(room)) {
      reveal(room)
    } else {
      publish(room)
    }
  }

  function bind(socket: GameSocket, room: Room, member: Member) {
    if (member.socketId && member.socketId !== socket.id) {
      const previous = io.sockets.sockets.get(member.socketId)
      if (previous) {
        previous.data = {}
        previous.disconnect(true)
      }
    }
    clearTimeout(room.cleanup)
    room.expiresAt = Infinity
    member.online = true
    member.socketId = socket.id
    socket.data = { room, member }
    if (!room.players.get(room.host)?.online) room.host = member.id
    return { session: { code: room.code, token: member.token } }
  }

  function addMember(socket: GameSocket, room: Room, name: string) {
    const member = {
      name, id: randomUUID(), token: randomUUID(),
      online: true, score: 0, answered: false, choice: null,
    }
    room.players.set(member.id, member)
    return bind(socket, room, member)
  }

  function lookup(value: unknown) {
    const room = rooms.get(roomCode(value))
    if (room && now() >= room.expiresAt) {
      dropRoom(room)
      return undefined
    }
    return room
  }

  io.on('connection', socket => {
    socket.on('create', (value, ack) => {
      if (typeof ack !== 'function') return
      if (socket.data.room) return ack({ error: 'Leave your current room first.' })
      const name = textValue(value, 24)
      if (!name) return ack({ error: 'Enter a display name.' })
      if (rooms.size >= maxRooms) return ack({ error: 'The server has reached its room limit.' })
      let code
      do {
        code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
      } while (rooms.has(code))
      const room: Room = {
        code, host: '', players: new Map(), cards: [], phase: 'lobby',
        round: 0, roundId: '', deadline: 0, expiresAt: Infinity,
      }
      rooms.set(code, room)
      ack(addMember(socket, room, name))
      publish(room)
    })

    socket.on('join', (data, ack) => {
      if (typeof ack !== 'function') return
      if (socket.data.room) return ack({ error: 'Leave your current room first.' })
      const name = textValue(data?.name, 24)
      if (!name) return ack({ error: 'Enter a display name.' })
      const room = lookup(data?.code)
      if (!room) return ack({ error: 'Room not found. Check the code and try again.' })
      if (room.phase !== 'lobby') return ack({ error: 'This room already started. Ask the host for a new room.' })
      if ([...room.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase())) {
        return ack({ error: 'That name is taken. Try a different one.' })
      }
      if (room.players.size >= maxPlayers) return ack({ error: 'This room is full.' })
      ack(addMember(socket, room, name))
      publish(room)
    })

    socket.on('resume', (data, ack) => {
      if (typeof ack !== 'function') return
      const room = lookup(data?.code)
      const member = room && [...room.players.values()].find(candidate => candidate.token === data?.token)
      if (!room || !member) return ack({ error: 'This room session has expired.' })
      if (socket.data.member && socket.data.member !== member) {
        return ack({ error: 'Leave your current room first.' })
      }
      ack(bind(socket, room, member))
      publish(room)
    })

    socket.on('start', ack => {
      if (typeof ack !== 'function') return
      const { room, member } = socket.data
      if (!room || !member || room.host !== member.id) return ack({ error: 'Only the host can start.' })
      if (room.phase !== 'lobby' && room.phase !== 'finished') return ack({ error: 'The game is running.' })
      if ([...room.players.values()].filter(player => player.online).length < 2) {
        return ack({ error: 'At least two online players are needed.' })
      }
      room.cards = deck(roundCount)
      room.round = 0
      for (const player of room.players.values()) player.score = 0
      ack({})
      beginRound(room)
    })

    socket.on('answer', (data, ack) => {
      if (typeof ack !== 'function') return
      const { room, member } = socket.data
      if (!room || !member || room.phase !== 'question' || data?.roundId !== room.roundId) {
        return ack({ error: 'This question is closed.' })
      }
      if (now() >= room.deadline) {
        reveal(room)
        return ack({ error: 'This question is closed.' })
      }
      if (member.answered) return ack({ error: 'Your answer is already locked.' })
      const card = room.cards[room.round - 1]
      if (!Number.isInteger(data.choice) || data.choice < 0 || data.choice >= card.options.length) {
        return ack({ error: 'Choose one of the answers.' })
      }
      member.choice = data.choice
      member.answered = true
      ack({})
      if (allOnlinePlayersAnswered(room)) {
        reveal(room)
      } else {
        publish(room)
      }
    })

    socket.on('leave', ack => {
      detach(socket, true)
      if (typeof ack === 'function') ack({})
    })
    socket.on('disconnect', () => detach(socket, false))
  })

  httpServer.once('close', () => {
    for (const room of rooms.values()) dropRoom(room)
  })

  return io
}
