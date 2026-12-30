<script setup lang="ts">
import { computed, ref } from 'vue'
import { Crown, Trophy, UserMinus } from '@lucide/vue'
import type { Command, Player, State } from '../shared/protocol.ts'

const props = defineProps<{ room: State }>()
const emit = defineEmits<{ command: [command: Command] }>()
const confirm = ref<HTMLDialogElement>()
const target = ref<Player>()
const rows = computed(() => props.room.standings ?? props.room.players)
const canManage = computed(() => props.room.host === props.room.me && props.room.phase !== 'finished')
function ask(player: Player) {
  target.value = player
  confirm.value?.showModal()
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
        <button v-if="canManage && p.id!==room.me" class="bare remove" :aria-label="'Remove ' + p.name" @click="ask(p)"><UserMinus/></button>
      </li>
    </ol>
    <template v-if="room.phase==='finished'">
      <p v-for="award in room.awards" :key="award.title" class="award"><b>{{ award.title }}</b><br>{{ award.name }} · {{ award.value }}</p>
      <p>Next game · {{ room.players.filter(p=>p.online && !p.spectator).map(p=>p.name + (p.ready?' ✓':'')).join(', ') }}</p>
    </template>
    <dialog v-if="canManage" v-backdrop ref="confirm" aria-label="Remove player">
      <h2>Remove {{ target?.name }}?</h2>
      <p>They will lose this seat and can rejoin with the room code.</p>
      <div class="tools sheet-actions">
        <button autofocus @click="confirm?.close()">Cancel</button>
        <button class="peach" @click="target && emit('command',{type:'remove',id:target.id}); confirm?.close()">Remove</button>
      </div>
    </dialog>
  </aside>
</template>

<style scoped>
.remove { min-width:36px; margin-left:auto; min-height:40px; color:#6a5977 }
.remove svg { margin:auto }
.award { background:#f1edff; padding:12px; border-radius:12px; font-size:.92rem }
.podium li:nth-child(-n+3) { border: 2px solid; margin-bottom:6px }
.podium li:first-child { background:#ffe384 }
@media(prefers-reduced-motion:no-preference) {
  .podium li { animation:enter .38s both }
  .podium li:first-child { animation-delay:.28s }
  .podium li:nth-child(2) { animation-delay:.14s }
}
</style>
