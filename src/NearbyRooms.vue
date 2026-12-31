<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { MapPin } from '@lucide/vue'
import type { Cell, Listing } from '../shared/nearby.ts'
import { locate } from './location.ts'

const props = defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ select: [code: string] }>()
const open = ref(false)
const status = ref('')
const rooms = ref<Listing[]>([])
let search: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined

function close() {
  search?.abort()
  clearTimeout(timer)
  open.value = false
  status.value = ''
  rooms.value = []
}

async function refresh(cell: Cell, signal: AbortSignal) {
  try {
    const response = await fetch('/api/nearby', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cell),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    })
    if (response.status === 429 && !signal.aborted) {
      rooms.value = []
      status.value = 'Too many searches. Try again in a minute or use a room code.'
      timer = setTimeout(() => lookup(signal), 60_000)
      return
    }
    if (!response.ok) throw new Error()
    const listings: Listing[] = await response.json()
    if (signal.aborted) return
    rooms.value = listings
    status.value = listings.length ? 'Choose a room to fill in its code.' : 'No rooms nearby yet. Checking every 15 seconds.'
  } catch {
    if (signal.aborted) return
    rooms.value = []
    status.value = 'Couldn’t check nearby rooms. Trying again in 15 seconds.'
  }
  timer = setTimeout(() => lookup(signal), 15000)
}

function find() {
  search = new AbortController()
  open.value = true
  status.value = 'Looking for nearby rooms…'
  void lookup(search.signal)
}

async function lookup(signal: AbortSignal) {
  if (signal.aborted) return
  if (document.hidden) return close()
  try {
    const cell = await locate()
    if (!signal.aborted) await refresh(cell, signal)
  } catch (error) {
    if (signal.aborted) return
    close()
    status.value = error instanceof Error ? error.message : 'Location unavailable. Enter a room code instead.'
  }
}

watch(() => props.disabled, disabled => { if (disabled) close() })
onUnmounted(close)
</script>

<template>
  <div class="nearby">
    <button type="button" class="bare" data-testid="nearby-find" :disabled="disabled"
      :aria-expanded="open" @click="open ? close() : find()">
      <MapPin :size="18"/> {{ open ? 'Close nearby search' : 'Find nearby rooms' }}
    </button>
    <small v-if="!open && !status">Find open lobbies within about 200 m using your approximate location.</small>
    <small v-if="status" role="status" data-testid="nearby-status">{{ status }}</small>
    <button v-for="room in rooms" :key="room.code" type="button" class="listing"
      data-testid="nearby-room" :disabled="disabled" @click="emit('select', room.code); close()">
      <span>{{ room.host }}</span><strong>{{ room.code }}</strong>
    </button>
  </div>
</template>

<style scoped>
.nearby { display:grid; gap:.45rem; min-width:0 }
.nearby .bare { justify-self:start; min-height:40px; padding:0; text-decoration:underline }
.listing { justify-content:space-between; padding:.6rem .8rem; font-size:1rem; text-align:left }
.listing span { overflow-wrap:anywhere }
.listing strong { letter-spacing:.06em }
</style>
