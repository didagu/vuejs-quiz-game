<script setup lang="ts">
import { computed } from 'vue'
import { reactions, type Command, type State } from '../shared/protocol.ts'
const props = defineProps<{ room: State; disabled: boolean }>()
const emit = defineEmits<{ command: [command: Command] }>()
const playing = computed(() => props.room.players.filter(p=>p.online && !p.spectator && !p.waiting))
const reconnecting = computed(() => playing.value.length > 0 && playing.value.every(p => p.answered) &&
  props.room.players.some(p => !p.online && !p.spectator && !p.answered))
const me = computed(() => props.room.players.find(p=>p.id===props.room.me))
</script>

<template>
  <div class="party-round">
    <div v-if="room.phase==='reveal'" class="reactions">
      <button v-for="reaction in reactions" :key="reaction" class="bare" :disabled="disabled"
        @click="emit('command',{type:'react',reaction})">{{ reaction }}<small>{{ room.players.filter(p=>p.reaction===reaction).length || '' }}</small></button>
      <button v-if="room.host===room.me" class="small lilac" :disabled="disabled" @click="emit('command',{type: room.paused?'continue':'pause'})">{{ room.paused?'Continue':'Pause' }}</button>
      <b v-else-if="room.paused">Paused by host</b>
    </div>
    <small v-if="room.paused" class="pause-info">If everyone disconnects, return to this tab within 24 hours to resume.</small>
    <div class="round-status">
      <b v-if="room.tieBreak">Sudden death</b>
      <b v-if="room.teams">🔵 {{ room.teams[0].score }} · 🟡 {{ room.teams[1].score }}</b>
      <b v-if="room.coop">Together · {{ room.coop.attempts ? Math.floor(100*room.coop.correct/room.coop.attempts)+'%' : '–' }} of {{ room.coop.goal }}%</b>
      <b v-if="(me?.streak ?? 0)>=3">🔥 {{ me?.streak }} in a row</b>
      <span v-if="room.phase==='question' && reconnecting" role="status">Waiting for a player to reconnect…</span>
      <span v-else-if="room.phase==='question'">{{ playing.filter(p=>p.answered).length }} / {{ playing.length }} locked in</span>
    </div>
  </div>
</template>

<style scoped>
.pause-info { display:block; text-align:center; font-size:.8rem }
.party-round { margin-top:4px }
.round-status,.reactions { display:flex; align-items:center; justify-content:center; gap:6px 14px; flex-wrap:wrap; font-size:.89rem }
.reactions { gap:3px; justify-content:space-between }
.reactions button.bare { font-size:1.25rem; gap:0; min-width:36px; min-height:42px }
.reactions small { font-size:.75rem }
.reactions button.small { padding:4px 8px; font-size:.85rem; min-height:40px }
@media (max-width:380px) { .reactions button.bare { min-width:30px; font-size:1rem } }
</style>
