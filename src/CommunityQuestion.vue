<script setup lang="ts">
import { ref } from 'vue'
import { Lightbulb } from '@lucide/vue'
import { ngCategories } from '../shared/settings.ts'
import CommunityDialog from './CommunityDialog.vue'
import { validateSubmission, type Submission } from './community.ts'

const dialog = ref<InstanceType<typeof CommunityDialog>>()
const fresh = () => ({ prompt: '', answer: '', wrong: ['', '', ''], explanation: '', reference: '',
  category: '', difficulty: 'medium', consent: false })
const draft = ref(fresh())

function prepare() {
  const data = draft.value
  if (!data.consent) return 'Please confirm that QuizBolt may publish your question.'
  const item: Submission = { kind: 'submission', consent: true, prompt: data.prompt.trim(), answer: data.answer.trim(),
    wrong: data.wrong.map(text => text.trim()), explanation: data.explanation.trim(),
    reference: data.reference.trim(), category: data.category, difficulty: data.difficulty }
  return validateSubmission(item) ?? item
}
</script>

<template>
  <button type="button" aria-haspopup="dialog" class="small idea" data-testid="suggest-question" @click="dialog?.open()">
    <Lightbulb aria-hidden="true"/> Suggest a question
  </button>
  <CommunityDialog ref="dialog" title="Suggest a Naija question" action="Send for review" :prepare="prepare" @delivered="draft=fresh()">
    <p>Write in your own words. A reviewer checks each question before it can appear in a quiz. Leave out personal details.</p>
    <div class="pair">
      <label>Category
        <select v-model="draft.category" required>
          <option value="" disabled>Choose one</option>
          <option v-for="(name,key) in ngCategories" :key="key" :value="key">{{ name }}</option>
        </select>
      </label>
      <label>Difficulty
        <select v-model="draft.difficulty">
          <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
        </select>
      </label>
    </div>
    <label>Question<textarea v-model="draft.prompt" rows="2" required minlength="12" maxlength="220" placeholder="Ask one clear question about Nigeria"/></label>
    <label>Correct answer<input v-model="draft.answer" required maxlength="100"></label>
    <label v-for="(_,i) in draft.wrong" :key="i">Wrong answer {{ i+1 }}<input v-model="draft.wrong[i]" required maxlength="100"></label>
    <label>Why is the answer correct?<textarea v-model="draft.explanation" required rows="3" minlength="10" maxlength="400"/></label>
    <label>Public source link<input v-model="draft.reference" required type="url" placeholder="https://" maxlength="400"></label>
    <label class="consent"><input type="checkbox" v-model="draft.consent" required>
      I have the right to share this contribution and give QuizBolt permission to edit and publish it.
    </label>
  </CommunityDialog>
</template>

<style scoped>
.idea { background:#ffda46 }
.pair { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(0,1fr); gap:.7rem }
.pair label { min-width:0 }
label.consent { display:flex; gap:.7rem; align-items:start }
.consent input { width:23px; min-height:23px; margin:.1rem 0; flex:none; accent-color:var(--ink) }
</style>
