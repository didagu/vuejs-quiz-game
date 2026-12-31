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
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 250
  let pendingAnswerUntil = 0
  let recoveredDeadline = 0

  const ticker = setInterval(() => {
    const state = room.value
    if (!state?.duration) return
    const now = performance.now()
    clock.value = now + offset
    // A sleeping phone can lose frames without receiving a socket close.
    // Ask for the saved seat, never replay a possibly accepted answer.
    if (!online.value || !navigator.onLine || document.hidden || state.paused) return
    const missingAnswer = pendingAnswerUntil > 0 && now >= pendingAnswerUntil
    const overdue = state.deadline > 0 && state.deadline !== recoveredDeadline && clock.value >= state.deadline + 1500
    if (missingAnswer || overdue) {
      if (clock.value >= state.deadline) recoveredDeadline = state.deadline
      disconnect()
      resume()
    }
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
    clearTimeout(snapshotTimer)
    const previous = socket
    socket = undefined
    onConfigured = undefined
    pendingAnswerUntil = 0
    clearEdits()
    previous?.close()
    online.value = busy.value = false
  }

  function reset() {
    disconnect()
    room.value = session.value = undefined
    recoveredDeadline = 0
    saveSession()
    retryDelay = 250
  }

  function resume() {
    const seat = session.value
    if (seat && !socket && navigator.onLine) connect(seat.code, { type: 'resume', token: seat.token })
  }

  function scheduleResume() {
    retry = setTimeout(resume, retryDelay)
    retryDelay = Math.min(retryDelay * 2, 4000)
  }

  function connect(path: string, handshake: Handshake) {
    const address = new URL('/ws/' + path, window.location.href)
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:'
    const connection = new WebSocket(address)
    socket = connection
    busy.value = true
    // A transport can open and acknowledge our seat but never deliver the
    // snapshot that enables play. Keep backing off until we actually see it.
    function expectSnapshot() {
      snapshotTimer = setTimeout(() => {
        if (socket !== connection || online.value) return
        disconnect()
        scheduleResume()
      }, 4000)
    }
    if (handshake.type === 'resume') expectSnapshot()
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
          if (handshake.type !== 'resume' && session.value) expectSnapshot()
        } else if (pendingAnswerUntil) {
          // A successful ack precedes the snapshot with our confirmed choice.
          if (message.error) {
            pendingAnswerUntil = 0
            busy.value = false
          }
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
        const changed = state.roundId !== room.value?.roundId || state.phase !== room.value?.phase
        if (pendingAnswerUntil && (state.choice !== null || changed)) {
          pendingAnswerUntil = 0
          busy.value = false
        }
        if (changed) error.value = ''
        offset = state.now - performance.now()
        clock.value = state.now
        room.value = state
        if (acknowledged) nextEdit(connection)
        if (!online.value) {
          clearTimeout(snapshotTimer)
          retryDelay = 250
          online.value = true
          busy.value = false
        }
      }
    })
    connection.addEventListener('close', ({ code }) => {
      if (socket !== connection) return
      clearTimeout(snapshotTimer)
      socket = undefined
      pendingAnswerUntil = 0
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
        scheduleResume()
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
    if (command.type === 'answer') pendingAnswerUntil = performance.now() + 2000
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
