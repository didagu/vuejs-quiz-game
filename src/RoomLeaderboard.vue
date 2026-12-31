<script setup lang="ts">
import { computed, ref } from 'vue'
import { Crown, Ellipsis, Trophy, UserMinus } from '@lucide/vue'
import type { Command, Player, State } from '../shared/protocol.ts'

const props = defineProps<{ room: State; disabled: boolean }>()
const emit = defineEmits<{ command: [command: Command] }>()
const confirm = ref<HTMLDialogElement>()
const selectedId = ref<string>()
const target = computed(() => props.room.players.find(p => p.id === selectedId.value))
const rows = computed(() => props.room.standings ?? props.room.players)
const canManage = computed(() => props.room.host === props.room.me && props.room.phase !== 'finished')
function ask(player: Player) {
  selectedId.value = player.id
  confirm.value?.showModal()
}
function manage(type: 'transfer' | 'remove') {
  if (target.value) emit('command', { type, id: target.value.id })
  confirm.value?.close()
}
</script>

<template>
  <aside class="panel" data-testid="leaderboard">
    <h2><Trophy fill="#ffda46"/> {{ room.phase==='lobby' ? 'Players' : 'Leaderboard' }}</h2>
    <ol aria-live="polite" :class="{podium:room.standings}">
      <li v-for="(p,index) in rows" :key="p.id" :class="{you:p.id===room.me}">
        <b class="avatar">{{ p.avatar || p.name.slice(0,1).toUpperCase() }}</b>
        <div>{{ p.name }}<small v-if="p.id===room.me"> (you)</small>
          <small v-if="room.rules?.mode==='teams' && !p.spectator"> · {{ p.team }}</small>
          <template v-if="!room.standings">
            <small v-if="!p.online"> · Offline</small>
            <small v-else-if="p.spectator"> · TV</small>
            <small v-else-if="p.waiting"> · Watching</small>
            <small v-else-if="p.ready"> · Ready</small>
            <small v-else-if="p.answered && room.phase==='question'"> · Locked</small>
            <span v-if="p.reaction">{{ p.reaction }}</span>
          </template>
          <small v-else-if="index<3 && rows[index].score===rows[0].score"> 🏆</small>
        </div>
        <Crown v-if="room.phase==='lobby' && p.id===room.host" aria-label="Host"/>
        <strong v-if="room.phase!=='lobby' && !p.spectator">{{ p.score }}</strong>
        <button v-if="canManage && p.id!==room.me" :disabled="disabled" class="bare manage" :aria-label="'Manage ' + p.name" aria-haspopup="dialog" @click="ask(p)"><Ellipsis/></button>
      </li>
    </ol>
    <template v-if="room.phase==='finished'">
      <p v-for="award in room.awards" :key="award.title" class="award"><b>{{ award.title }}</b><br>{{ award.name }} · {{ award.value }}</p>
      <p>Next game · {{ room.players.filter(p=>p.online && !p.spectator).map(p=>p.name + (p.ready?' ✓':'')).join(', ') }}</p>
    </template>
    <dialog v-if="canManage" v-backdrop ref="confirm" aria-labelledby="manage-title">
      <h2 id="manage-title" class="sheet-heading">{{ target?.name ?? 'Player left' }}</h2>
      <div v-if="target" class="sheet-content">
        <template v-if="target.online">
          <p>Pass the room controls to {{ target.name }} and keep your seat.</p>
          <button class="wide lilac" :disabled="disabled" @click="manage('transfer')"><Crown/> Make host</button>
        </template>
        <p>Removing {{ target.name }} frees their seat. They can rejoin with the room code.</p>
        <button class="wide peach" :disabled="disabled" @click="manage('remove')"><UserMinus/> Remove</button>
      </div>
      <button autofocus class="wide cancel" @click="confirm?.close()">Cancel</button>
    </dialog>
  </aside>
</template>

<style scoped>
.manage { min-width:40px; margin-left:auto; min-height:40px; color:#6a5977 }
.manage svg { margin:auto }
.cancel { margin-top:1rem }
.award { background:#f1edff; padding:12px; border-radius:12px; font-size:.92rem }
.podium li:nth-child(-n+3) { border: 2px solid; margin-bottom:6px }
.podium li:first-child { background:#ffe384 }
@media(prefers-reduced-motion:no-preference) {
  .podium li { animation:enter .38s both }
  .podium li:first-child { animation-delay:.28s }
  .podium li:nth-child(2) { animation-delay:.14s }
}
</style>
