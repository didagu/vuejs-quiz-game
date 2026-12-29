<script setup lang="ts">
import { Crown, Trophy } from '@lucide/vue'
import type { State } from '../shared/protocol.ts'

defineProps<{ room: State }>()
</script>

<template>
  <aside class="panel" data-testid="leaderboard">
    <h2><Trophy fill="#ffda46"/> {{ room.phase==='lobby' ? 'Players' : 'Leaderboard' }}</h2>
    <ol aria-live="polite">
      <li v-for="p in room.players" :key="p.id" :class="{you:p.id===room.me}">
        <b class="avatar">{{ p.name.slice(0,1).toUpperCase() }}</b>
        <div>{{ p.name }}<small v-if="p.id===room.me"> (you)</small>
          <small v-if="!p.online"> · Offline</small>
          <small v-else-if="p.answered && room.phase==='question'"> · Locked</small>
        </div>
        <Crown v-if="room.phase==='lobby' && p.id===room.host" aria-label="Host"/>
        <strong v-if="room.phase!=='lobby'">{{ p.score }}</strong>
      </li>
    </ol>
  </aside>
</template>
