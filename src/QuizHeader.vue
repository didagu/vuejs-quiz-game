<script setup lang="ts">
import { ref } from 'vue'
import { CircleHelp, LogOut, X } from '@lucide/vue'
import GameSettings from './GameSettings.vue'

defineProps<{ playing: boolean; solo: boolean; disabled: boolean }>()
const emit = defineEmits<{ leave: []; credits: [] }>()
const timed = defineModel<boolean>('timed', { required: true })
const help = ref<HTMLDialogElement>()
</script>

<template>
  <header>
    <div class="brand"><img src="/bolt.svg" alt="">QuizBolt</div>
    <button v-if="playing" class="small" @click="emit('leave')"><LogOut/> Leave {{ solo ? 'quiz' : 'room' }}</button>
    <div v-else class="tools">
      <GameSettings v-model:timed="timed" :disabled="disabled"/>
      <button class="small" :disabled="disabled" @click="help?.showModal()"><CircleHelp/> How to play</button>
    </div>
  </header>
  <dialog v-backdrop v-if="!playing" ref="help" aria-labelledby="instructions">
    <div class="sheet-heading">
      <button class="small close" aria-label="Close instructions" @click="help?.close()"><X/></button>
      <h2 id="instructions">How to play</h2>
    </div>
    <div class="sheet-content">
      <p><b>With friends</b> · Share a link, QR code or six-character code. Or enable Show nearby so friends can find the lobby under Join a room. Two players can start. Joining late? Play the current question if at least five seconds remain, or start on the next one.</p>
      <p>The host can choose the length, timer and topics. Each round ends when everyone answers or time runs out. Every correct answer earns 100 points plus up to 100 for speed. In untimed games the bonus fades over 15 seconds, and you can still answer afterward. Ties share the win unless the host enables sudden death.</p>
      <p><b>Party settings</b> · Play individually, form two teams or work toward a shared goal. A TV can host without scoring. Pause a reveal to discuss it, or choose 0s to skip straight to the next question. Review answers at the end.</p>
      <p><b>Fresh questions</b> · Check the count before playing. If you run out, switch off Fresh only to replay older questions.</p>
      <p><b>Solo</b> · Quick Play gives you ten questions with an optional 15-second timer. Customize a quiz to choose the length, timer and topics. Select an answer to see the correct one, then move on when ready. Challenge friends from results or play Daily Naija together from different places.</p>
    </div>
    <div class="sheet-actions">
      <button class="small" @click="help?.close(); emit('credits')">Credits</button>
      <button class="mint sheet-done" @click="help?.close()">Got it</button>
    </div>
  </dialog>
</template>
