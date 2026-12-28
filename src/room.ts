import { computed, ref, shallowRef } from 'vue'
import { io, type Socket } from 'socket.io-client'
import type { ClientEvents, Reply, ServerEvents, Session, State } from '../shared/protocol.ts'

const key = 'quizbolt-room'
export function useRoom() {
  const socket: Socket<ServerEvents, ClientEvents> = io({ transports: ['websocket'], autoConnect: false })
  const room = shallowRef<State>()
  const error = ref('')
  const online = ref(false)
  const busy = ref(false)
  const session = ref<Session | undefined>(JSON.parse(sessionStorage.getItem(key) || 'null'))
  const offline = computed(() => !!session.value && !online.value)
  const clock = ref(0)
  let offset = 0
  setInterval(() => { if (room.value?.duration) clock.value = performance.now() + offset }, 100)
  const remaining = computed(() => Math.max(0, (room.value?.deadline ?? 0) - clock.value))

  function reset() {
    room.value = session.value = undefined
    sessionStorage.removeItem(key)
    busy.value = false
  }
  function reply(result: Reply) {
    busy.value = false
    error.value = result.error || ''
    if (result.session) {
      session.value = result.session
      sessionStorage.setItem(key, JSON.stringify(result.session))
    }
  }
  socket.on('connect', () => {
    if (!session.value) {
      online.value = true
      return
    }
    socket.emit('resume', session.value, result => {
      if (result.error) reset()
      reply(result)
      online.value = true
    })
  })
  socket.on('state', state => {
    if (state.roundId !== room.value?.roundId || state.phase !== room.value?.phase) error.value = ''
    offset = state.now - performance.now()
    clock.value = state.now
    room.value = state
  })
  socket.on('disconnect', reason => {
    online.value = busy.value = false
    if (reason === 'io server disconnect') {
      reset()
      error.value = 'Your seat moved to another tab.'
    }
  })
  socket.connect()

  function enter(name: string, code?: string) {
    if (!online.value) {
      socket.connect()
      error.value = 'Connecting to the game server. Try again in a moment.'
      return
    }
    busy.value = true
    if (code === undefined) socket.emit('create', name, reply)
    else socket.emit('join', { name, code }, reply)
  }
  function start() {
    busy.value = true
    socket.emit('start', reply)
  }
  function answer(choice: number) {
    if (!room.value || busy.value || !online.value) return
    busy.value = true
    socket.emit('answer', { roundId: room.value.roundId, choice }, reply)
  }
  function leave() {
    if (socket.connected) socket.emit('leave', () => {})
    reset()
    error.value = ''
  }
  return { room, error, offline, busy, remaining, enter, start, answer, leave }
}
