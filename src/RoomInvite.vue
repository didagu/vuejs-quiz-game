<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import ShareRoom from './ShareRoom.vue'
import { Check, Copy, Users } from '@lucide/vue'

const props = defineProps<{ code: string; online: number }>()
const copied = ref<boolean>()
let reset: ReturnType<typeof setTimeout>
onScopeDispose(() => clearTimeout(reset))

async function copyCode() {
  clearTimeout(reset)
  try {
    await navigator.clipboard.writeText(props.code)
    copied.value = true
    reset = setTimeout(() => copied.value = undefined, 2500)
  } catch {
    copied.value = false
  }
}
</script>

<template>
  <div class="invite">
    <h1 tabindex="-1">Room code</h1>
    <strong><Users/> {{ online }}/12 online</strong>
    <div class="code">
      <span class="copy" data-testid="room-code">{{ code }}</span>
      <button class="small" @click="copyCode"><Check v-if="copied"/><Copy v-else/> Copy</button>
    </div>
    <ShareRoom :code="code"/>
    <slot/>
    <small v-if="copied!==undefined" role="status">{{ copied ? 'Code copied' : 'Select the code above to copy it manually.' }}</small>
  </div>
</template>

<style scoped>
.invite, .code, strong { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: space-between }
h1 { font-size: 1.3rem }
strong { font-size: .9rem }
strong svg { width: 18px }
.code { width: 100%; margin-block: 6px }
.copy { padding: 4px 8px; border-radius: 8px; user-select: all; -webkit-user-select: all }
</style>
