<script setup lang="ts">
import { ref } from 'vue'
import { describeSettings, parseSettings, type QuizSettings } from '../shared/settings.ts'

const props = defineProps<{ live: boolean; draft: QuizSettings }>()
const emit = defineEmits<{ load: [settings: QuizSettings] }>()
const key = 'quizbolt.presets.' + (props.live ? 'live' : 'solo')
function read(): QuizSettings[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(data)) return data.slice(0, 8).flatMap(value => parseSettings(value, props.live) ?? [])
  } catch { /* Ignore invalid preferences. */ }
  return []
}
const presets = ref(read())
const status = ref('')
function write(next: QuizSettings[]) {
  presets.value = next
  try {
    localStorage.setItem(key, JSON.stringify(next))
    status.value = 'Updated on this device.'
  } catch { status.value = 'Storage unavailable. Saved for this setup only.' }
}
function save() {
  const settings = parseSettings(props.draft, props.live)
  if (!settings) return
  const rest = presets.value.filter(item => describeSettings(item) !== describeSettings(settings))
  if (rest.length >= 8) {
    status.value = 'Remove a preset to save another.'
    return
  }
  write([settings, ...rest])
}
</script>

<template>
  <details>
    <summary>Saved presets ({{ presets.length }})</summary>
    <div>
      <button class="small" data-testid="preset-save" @click="save">Save current settings</button>
      <small role="status">{{ status }}</small>
    </div>
    <div v-for="(item, index) in presets" :key="describeSettings(item)">
      <button class="small" data-testid="preset-load" @click="emit('load', item)">{{ describeSettings(item) }}</button>
      <button class="bare small" :aria-label="'Remove ' + describeSettings(item)" @click="write(presets.filter((_, i) => index !== i))">Remove</button>
    </div>
  </details>
</template>

<style scoped>
details { grid-column: 1 / -1; order: 2; font-size: .9rem }
summary { cursor: pointer; font-weight: 700; padding: .5rem 0 }
div { display: flex; align-items: center; gap: .8rem; margin-top: .7rem }
button { text-align: left; line-height: 1.35; white-space: normal; min-width: 0 }
.bare { flex: none }
</style>
