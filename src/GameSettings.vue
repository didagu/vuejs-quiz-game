<script setup lang="ts">
import { ref } from 'vue'
import { Check, Settings, Timer, Volume2, X } from '@lucide/vue'

import { soundEnabled } from './sounds.ts'

const timed = defineModel<boolean>('timed', { required: true })
defineProps<{ disabled: boolean }>()
const dialog = ref<HTMLDialogElement>()
</script>

<template>
  <button class="small" aria-label="Settings" data-testid="settings" :disabled="disabled" @click="dialog?.showModal()">
    <Settings/><span>Settings</span>
  </button>
  <dialog v-backdrop ref="dialog" aria-labelledby="settings-title">
    <div class="sheet-heading">
      <button class="small close" aria-label="Close settings" @click="dialog?.close()"><X/></button>
      <h2 id="settings-title">Quick Play settings</h2>
    </div>
    <div class="sheet-content">
      <label class="setting">
        <Timer/> Quick Play timer
        <input type="checkbox" v-model="timed" data-testid="solo-timer">
      </label>
      <p>Set a 15-second limit for each Quick Play question. Custom solo and rooms have their own timers.</p>
      <label class="setting">
        <Volume2/> Sound effects
        <input type="checkbox" v-model="soundEnabled" data-testid="sounds">
      </label>
      <p>Hear the last three seconds, correct answers and results in solo and live games.</p>
    </div>
    <button class="mint wide" data-testid="done" @click="dialog?.close()"><Check/> Done</button>
  </dialog>
</template>

<style scoped>
p { font-size: .93rem; margin: .5rem 0 .9rem }
.setting { display: flex; align-items: center; gap: .5rem; border: 2px solid var(--ink); padding: .7rem; border-radius: 14px; margin-top: .55rem; cursor: pointer }
.setting:has(input:checked) { background: #f1edff }
.sheet-heading { display: flex; justify-content: space-between; align-items: center; gap: .65rem }
.close { order: 1; flex: none }
@media (width > 850px) and (height > 500px) {
  .sheet-heading { margin-bottom: 1.2rem }
}
input { width: 22px; height: 22px; min-height: 0; margin: 0; accent-color: #51409c; cursor: pointer }
input[type=checkbox] { margin-left: auto }
@media(max-width: 610px) {
  .small span { display: none }
  .small { width: 46px }
}
</style>
