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
      <p><b>With friends</b> · Create a room and give friends the six-character code. Open a second tab to try it together. The host starts when at least two players are online.</p>
      <p>The host can choose the length, timer and topics. Each round ends when everyone answers or time runs out. Correct answers earn 100 points. A tie means a shared win.</p>
      <p><b>Solo</b> · Quick Play gives you ten questions with an optional 15-second timer. Customize a quiz to choose the length, timer and topics. Select an answer to see the correct one, then move on when ready.</p>
    </div>
    <div class="sheet-actions">
      <button class="small" @click="help?.close(); emit('credits')">Credits</button>
      <button class="mint sheet-done" @click="help?.close()">Got it</button>
    </div>
  </dialog>
</template>
