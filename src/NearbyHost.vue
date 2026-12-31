<script setup lang="ts">
import { onMounted, onScopeDispose, ref, watch } from 'vue'
import type { Command } from '../shared/protocol.ts'
import { locate } from './location.ts'

const props = defineProps<{
  listed: boolean; disabled: boolean; full: boolean; auto: boolean
  send: (command: Command) => boolean
}>()
const emit = defineEmits<{ consumed: [] }>()
const finding = ref(false)
const notice = ref('')
let timer: ReturnType<typeof setTimeout>
let generation = 0
function cancel() {
  clearTimeout(timer)
  generation++
  finding.value = false
}
function hide() {
  cancel()
  if (props.listed && !props.send({ type: 'nearby', cell: null })) {
    notice.value = 'Couldn’t stop sharing. Listings expire within 90 seconds.'
  }
}
async function share() {
  cancel()
  if (props.full) return
  const id = generation
  finding.value = true
  try {
    const cell = await locate()
    if (generation !== id) return
    if (!props.send({ type: 'nearby', cell })) {
      notice.value = 'Couldn’t share this lobby. Try again when your changes finish saving.'
      hide()
      return
    }
    timer = setTimeout(() => {
      if (props.listed && !document.hidden) share()
      else hide()
    }, 40_000)
  } catch (error) {
    if (generation !== id) return
    notice.value = error instanceof Error ? error.message : 'Location is unavailable.'
    hide()
  } finally {
    if (generation === id) finding.value = false
  }
}
function toggle(event: Event) {
  const input = event.target as HTMLInputElement
  input.checked = props.listed
  notice.value = ''
  if (props.listed || finding.value) hide()
  else share()
}
watch(() => props.listed, value => { if (!value) cancel() })
watch(() => props.full, value => { if (value) cancel() })
onMounted(() => {
  if (props.auto) {
    emit('consumed')
    share()
  }
})
onScopeDispose(cancel)
</script>
<template>
  <label :class="{ active: listed }" title="Share your display name and room code with players within about 200 m">
    <input data-testid="nearby-host" type="checkbox" :checked="listed || finding" :disabled="disabled || full"
      @change="toggle">
    {{ full ? 'Room full' : listed ? 'Visible nearby' : finding ? 'Locating…' : 'Show nearby' }}
  </label>
  <small v-if="notice" role="status">{{ notice }}</small>
</template>
<style scoped>
label { display: flex; align-items: center; font-size: .86rem; gap: 6px; min-height: 38px; cursor: pointer }
input { width: 20px; height: 20px; min-height: 0; margin: 0; accent-color: #51409c }
.active { color: #15593e }
small { width: 100% }
</style>
