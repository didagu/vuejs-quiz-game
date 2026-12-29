<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { Check, Copy, Users } from '@lucide/vue'

const props = defineProps<{ code: string }>()
const emit = defineEmits<{ error: [message: string] }>()
const copied = ref(false)
let reset: ReturnType<typeof setTimeout>
onScopeDispose(() => clearTimeout(reset))

async function copyCode() {
  try {
    await navigator.clipboard.writeText(props.code)
    copied.value = true
    clearTimeout(reset)
    reset = setTimeout(() => copied.value = false, 2000)
  } catch {
    emit('error', 'Select the room code to copy it manually.')
  }
}
</script>

<template>
  <div class="center">
    <Users class="big"/>
    <h1 tabindex="-1">Invite your crew</h1>
    <p>Share this room code with friends.</p>
    <button class="copy" @click="copyCode"><span data-testid="room-code">{{ code }}</span><Copy v-if="!copied"/><Check v-else/></button>
  </div>
</template>
