<script setup lang="ts">
import { ref } from 'vue'
import { Flag } from '@lucide/vue'
import { cardKey } from '../shared/sample.ts'
import type { Result } from './progress.ts'
import type { Report } from './community.ts'
import CommunityDialog from './CommunityDialog.vue'

const props = defineProps<{ item: Result }>()
const dialog = ref<InstanceType<typeof CommunityDialog>>()
const reason = ref<Report['reason']>('incorrect')
const note = ref('')
const reported = ref(false)

function prepare(): Report {
  const item = props.item
  return { kind: 'report', questionId: cardKey(item), revision: item.revision ?? 1,
    prompt: item.prompt, answer: item.answer, reason: reason.value, note: note.value.trim() || undefined }
}
</script>

<template>
  <button class="bare report" type="button" aria-haspopup="dialog" :disabled="reported"
    data-testid="report-question" @click="dialog?.open()">
    <Flag :size="17" aria-hidden="true"/>{{ reported ? 'Reported' : 'Report question' }}
  </button>
  <CommunityDialog ref="dialog" title="Report question" action="Send report" :prepare="prepare" @delivered="reported=true">
    <div class="quote"><b>{{ item.prompt }}</b><br>Answer shown · {{ item.answer }}</div>
    <label>What’s wrong?
      <select v-model="reason">
        <option value="incorrect">Incorrect answer</option>
        <option value="unclear">Unclear question</option>
        <option value="outdated">Outdated information</option>
        <option value="other">Something else</option>
      </select>
    </label>
    <label>Correction or source (optional)
      <textarea v-model="note" rows="4" maxlength="400" placeholder="What should we check?"/>
    </label>
    <p>Leave out personal details, player names and room codes. A reviewer checks reports before making changes.</p>
  </CommunityDialog>
</template>

<style scoped>
.report { font-size:.9rem; text-decoration:underline; text-underline-offset:3px }
.quote { padding:.85rem; border-radius:14px; background:var(--paper); overflow-wrap:anywhere }
</style>
