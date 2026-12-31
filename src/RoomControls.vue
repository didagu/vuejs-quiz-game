<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, SlidersHorizontal } from '@lucide/vue'
import { defaultSettings, describeSettings } from '../shared/settings.ts'
import type { State } from '../shared/protocol.ts'

const props = defineProps<{ room: State; onlineCount: number; disabled: boolean }>()
const emit = defineEmits<{ customize: []; start: [] }>()

const roomSettings = computed(() => props.room.settings ?? defaultSettings(true))
const available = computed(() => props.room.available)
const hasFewerQuestions = computed(() => available.value !== undefined && available.value < roomSettings.value.count)
const isHost = computed(() => props.room.me === props.room.host)
const startLabel = computed(() => {
  if (props.onlineCount < 2) return 'Waiting for another player'
  if (hasFewerQuestions.value) {
    const unit = available.value === 1 ? 'question' : 'questions'
    return `Play ${available.value} ${unit}`
  }
  return props.room.phase === 'lobby' ? 'Start game' : 'Play again'
})
</script>

<template>
  <div class="room-settings center">
    <p data-testid="room-settings">{{ describeSettings(roomSettings) }}</p>
    <p v-if="hasFewerQuestions" role="status">Only {{ available }} of {{ roomSettings.count }} questions are ready. The host can shorten the game or change the settings.</p>
    <button v-if="isHost" class="small setup-trigger" data-testid="custom-live" aria-haspopup="dialog" :disabled="disabled" @click="emit('customize')"><SlidersHorizontal/> {{ room.phase === 'lobby' ? 'Edit quiz' : 'Customize quiz' }}</button>
  </div>
  <!-- The lobby target is recreated after results. Remount to resolve the new element. -->
  <Teleport v-if="isHost" :key="room.phase" defer to="#lobby-start" :disabled="room.phase !== 'lobby'">
    <button class="mint wide" data-testid="start" :disabled="disabled || onlineCount < 2" @click="emit('start')">{{ startLabel }}<ArrowRight/></button>
  </Teleport>
  <p v-else-if="room.players.some(p => p.id === room.host && !p.online)" class="center" role="status">Waiting for the host to reconnect…</p>
  <p v-else class="center" role="status">Waiting for the host to start{{ room.phase === 'finished' ? ' a rematch' : '…' }}</p>
</template>
