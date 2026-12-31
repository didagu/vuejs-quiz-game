<script setup lang="ts">
import { flagDescription } from './flags.ts'
import { computed, ref } from 'vue'
import { RotateCcw } from '@lucide/vue'
import { accuracy, isMiss, type Progress, type Result } from './progress.ts'
import { cardKey } from '../shared/sample.ts'
import QuestionReport from './QuestionReport.vue'

const props = defineProps<{ review: Result[]; progress: Progress; live?: boolean; title?: string; disabled?: boolean }>()
defineEmits<{ retry: [items: Result[]] }>()
const onlyMisses = ref(false)
const misses = computed(() => props.review.filter(isMiss))
const recap = computed(() => {
  const categories = new Map<string, {right:number; total:number}>()
  let right = 0, total = 0, run = 0, best = 0
  for (const item of props.review) {
    if (item.status === 'waiting') {
      run = 0
      continue
    }
    const value = categories.get(item.category) ?? {right:0, total:0}
    total++
    value.total++
    if (item.status === 'correct') {
      right++
      value.right++
      best = Math.max(best, ++run)
    } else run = 0
    categories.set(item.category, value)
  }
  const ranked = [...categories].sort((a,b) => accuracy(b[1])-accuracy(a[1]))
  const ends = ranked.length > 1 && accuracy(ranked[0][1]) !== accuracy(ranked.at(-1)![1])
  return { total, best, rate:accuracy({right,total}), strongest:ends && ranked[0][0], weakest:ends && ranked.at(-1)![0] }
})
const tally = (item: Result) => props.progress.questions['/' + cardKey(item)]
const label = { correct: 'Correct', wrong: 'Incorrect', missed: 'No answer', waiting: 'Sat out' }
</script>

<template>
  <details class="review">
    <summary>{{ title ?? 'Review answers' }} ({{ review.length }})</summary>
    <p v-if="recap.total" class="recap">
      <b>{{ recap.rate }}% accuracy · Best streak {{ recap.best }}</b>
      <template v-if="recap.strongest"><br>Strongest · {{ recap.strongest }}<br>To practise · {{ recap.weakest }}</template>
    </p>
    <div v-if="misses.length" class="actions">
      <button class="small mint" data-testid="retry-misses" :disabled="disabled" @click="$emit('retry', review)">
        <RotateCcw/> Retry {{ misses.length }} missed
      </button>
      <button class="small" :aria-pressed="onlyMisses" @click="onlyMisses=!onlyMisses">{{ onlyMisses ? 'Show all' : 'Misses only' }}</button>
    </div>
    <small v-if="live && misses.length">Retrying leaves this room and starts solo practice.</small>
    <article v-for="(item, index) in review" v-show="!onlyMisses || isMiss(item)" :key="index">
      <small><strong :class="item.status">{{ label[item.status] }}</strong><span v-if="item.points"> +{{ item.points }}</span> · {{ item.category }}</small>
      <h3>{{ index + 1 }}. {{ item.prompt }}</h3>
      <img v-if="item.flag" :src="`/flags/${item.flag}.svg`" width="96" :alt="flagDescription(item.flag)">
      <p v-if="item.status==='wrong' && item.choice!==null">You chose {{ item.options[item.choice] }}</p>
      <p><b>{{ item.answer }}</b></p>
      <p>{{ item.explanation }}</p>
      <small v-if="tally(item)">{{ tally(item).right }}/{{ tally(item).total }} right on this device · {{ accuracy(tally(item)) }}%</small>
      <div class="actions">
        <a v-if="item.reference?.startsWith('https://')" :href="item.reference" target="_blank" rel="noopener noreferrer">View question source</a>
        <QuestionReport :item="item"/>
      </div>
    </article>
  </details>
</template>

<style scoped>
.actions { display:flex; flex-wrap:wrap; gap:.65rem; align-items:center; margin:.8rem 0 }
article { padding-top:1rem }
h3 { margin:.6rem 0; line-height:1.25 }
strong { border-radius:1rem; padding:.15rem .6rem; background:var(--lilac) }
.correct { background:var(--mint) }
.wrong,.missed { background:var(--peach) }
</style>
