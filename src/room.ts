import type { QuizSettings } from '../shared/settings.ts'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import type { Command, Handshake, ServerMessage, Session, State } from '../shared/protocol.ts'

type PartyEdit = Extract<Command, { type: 'rules' | 'profile' | 'nearby' }>
const key = 'quizbolt-room'
export function useRoom() {
  const room = shallowRef<State>()
  const error = ref('')
  const online = ref(false)
  const busy = ref(false)
  // Keep the in-flight edit first. Collapse queued edits by kind so a burst
  // of taps sends at most one more update of each kind, even during a listing refresh.
  const edits = shallowRef<PartyEdit[]>([])
  const editingParty = computed(() => edits.value.length > 0)
  const partyRoom = computed(() => {
    const state = room.value
    if (!state || !editingParty.value || state.phase !== 'lobby') return state
    const draft = { ...state }
    for (const edit of edits.value) {
      if (edit.type === 'rules') draft.rules = edit.rules
      else if (edit.type === 'profile') {
        const { type, ...profile } = edit
        draft.players = draft.players.map(p => p.id === state.me ? { ...p, ...profile } : p)
      }
    }
    return draft
  })
  let acknowledged = false
  function clearEdits() {
    edits.value = []
    acknowledged = false
  }
  function nextEdit(connection: WebSocket) {
    acknowledged = false
    edits.value = room.value?.phase === 'lobby' ? edits.value.slice(1) : []
    if (edits.value.length && connection.readyState === WebSocket.OPEN) {
      connection.send(JSON.stringify(edits.value[0]))
    } else {
      clearEdits()
      busy.value = false
    }
  }
  const session = ref<Session | undefined>()
  try {
    session.value = JSON.parse(sessionStorage.getItem(key) || 'null') ?? undefined
  } catch {
    saveSession()
  }
  // The first snapshot confirms the current room phase, including on reconnect.
  const offline = computed(() => !!session.value && !online.value)
  const clock = ref(0)
  let offset = 0
  let socket: WebSocket | undefined
  let onConfigured: (() => void) | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 250

  const ticker = setInterval(() => {
    if (room.value?.duration) clock.value = performance.now() + offset
  }, 100)
  const remaining = computed(() => Math.max(0, (room.value?.deadline ?? 0) - clock.value))

  function saveSession(seat?: Session) {
    try {
      if (seat) sessionStorage.setItem(key, JSON.stringify(seat))
      else sessionStorage.removeItem(key)
    } catch { /* The active tab can still reconnect using its in-memory seat. */ }
  }

  function disconnect() {
    clearTimeout(retry)
    const previous = socket
    socket = undefined
    onConfigured = undefined
    clearEdits()
    previous?.close()
    online.value = busy.value = false
  }

  function reset() {
    disconnect()
    room.value = session.value = undefined
    saveSession()
    retryDelay = 250
  }

  function resume() {
    const seat = session.value
    if (seat && !socket && navigator.onLine) connect(seat.code, { type: 'resume', token: seat.token })
  }

  function connect(path: string, handshake: Handshake) {
    const address = new URL('/ws/' + path, window.location.href)
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:'
    const connection = new WebSocket(address)
    socket = connection
    busy.value = true
    let handshaking = true
    connection.addEventListener('open', () => {
      if (socket === connection) connection.send(JSON.stringify(handshake))
    })
    connection.addEventListener('message', (event: MessageEvent<string>) => {
      if (socket !== connection) return
      const message: ServerMessage = JSON.parse(event.data)
      if (message.type === 'ack') {
        error.value = message.error ?? ''
        if (handshaking) {
          handshaking = false
          if (message.error) {
            reset()
            return
          }
          if (message.session) {
            session.value = message.session
            saveSession(message.session)
          }
          retryDelay = 250
        } else if (editingParty.value) {
          // The server sends a successful ack followed by its snapshot.
          // Keep the draft visible until that snapshot replaces it.
          if (message.error) nextEdit(connection)
          else acknowledged = true
        } else {
          busy.value = false
          const configured = onConfigured
          onConfigured = undefined
          if (!message.error) configured?.()
        }
      } else if (message.type === 'state') {
        const { state } = message
        if (state.roundId !== room.value?.roundId || state.phase !== room.value?.phase) error.value = ''
        offset = state.now - performance.now()
        clock.value = state.now
        room.value = state
        if (acknowledged) nextEdit(connection)
        if (!online.value) {
          online.value = true
          busy.value = false
        }
      }
    })
    connection.addEventListener('close', ({ code }) => {
      if (socket !== connection) return
      socket = undefined
      clearEdits()
      onConfigured = undefined
      online.value = busy.value = false
      if (code === 4002) {
        reset()
        error.value = 'The host removed you from this room.'
      } else if (code === 4001) {
        reset()
        error.value = 'Your seat moved to another tab.'
      } else if (session.value) {
        retry = setTimeout(resume, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 4000)
      } else {
        error.value = 'Could not connect to the game server. Try again in a moment.'
      }
    })
  }

  function enter(name: string, code?: string, avatar?: string, spectator?: boolean) {
    if (busy.value || session.value) return
    error.value = ''
    if (code === undefined) {
      connect('new', { type: 'create', name, avatar, spectator })
    } else {
      const roomCode = code.trim().toUpperCase()
      if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
        error.value = 'Enter a six-character room code.'
        return
      }
      connect(roomCode, { type: 'join', name, avatar, spectator })
    }
  }

  function send(command: Command) {
    if (!online.value || socket?.readyState !== WebSocket.OPEN) return false
    if (command.type === 'rules' || command.type === 'profile' || command.type === 'nearby') {
      if (room.value?.phase !== 'lobby' || (busy.value && !editingParty.value)) return false
      if (editingParty.value) {
        const pending = edits.value.slice()
        const index = pending.findIndex((edit, i) => i > 0 && edit.type === command.type)
        if (index < 0) pending.push(command)
        else pending[index] = { ...pending[index], ...command }
        edits.value = pending
        return true
      }
      edits.value = [command]
    } else if (busy.value) return false
    busy.value = true
    socket.send(JSON.stringify(command))
    return true
  }
  function configure(settings: QuizSettings, onSaved: () => void) {
    if (send({ type: 'configure', settings })) onConfigured = onSaved
  }
  function start() {
    send({ type: 'start' })
  }
  function answer(choice: number) {
    if (room.value) send({ type: 'answer', roundId: room.value.roundId, choice })
  }
  function leave() {
    if (socket?.readyState === WebSocket.OPEN && session.value) socket.send(JSON.stringify({ type: 'leave' }))
    reset()
    error.value = ''
  }

  // A browser can go offline before the socket's close handshake completes.
  window.addEventListener('offline', disconnect)
  window.addEventListener('online', resume)
  resume()
  onScopeDispose(() => {
    window.removeEventListener('offline', disconnect)
    window.removeEventListener('online', resume)
    clearInterval(ticker)
    disconnect()
  })
  return { room, partyRoom, editingParty, error, offline, busy, remaining, enter, send, configure, start, answer, leave }
}
