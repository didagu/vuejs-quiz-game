<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import { ChartNoAxesColumn, CalendarDays, X, Swords } from '@lucide/vue'
import { lagosDay, type Challenge, type Daily } from '../shared/social.ts'
import { sample } from '../shared/sample.ts'
import { Solo } from './solo.ts'
import { accuracy, dayGap, type Progress, type Result } from './progress.ts'
import AnswerReview from './AnswerReview.vue'
import ScoreShare from './ScoreShare.vue'

const props = defineProps<{ progress: Progress; disabled: boolean; saved: boolean }>()
const emit = defineEmits<{ play: [solo: Solo]; retry: [review: Result[]]; reset: [] }>()
const stats = ref<HTMLDialogElement>()
const confirmReset = ref(false)
const today = ref(lagosDay())
const timer = setInterval(() => { today.value = lagosDay() }, 30000)
const request = new AbortController()
onScopeDispose(() => { clearInterval(timer); request.abort() })
const daily = computed(() => props.progress.daily)
const done = computed(() => daily.value?.day === today.value)
const streak = computed(() => daily.value && dayGap(daily.value.day, today.value) <= 1 ? daily.value.streak : 0)
const ranks = computed(() => Object.entries(props.progress.categories)
  .map(([key, tally]) => ({ name: key.slice(1), ...tally, rate: accuracy(tally) }))
  .sort((a, b) => b.rate - a.rate || b.total - a.total))
const busy = ref(false)
const error = ref('')
const invite = ref<Challenge>()
const url = new URL(location.href)
const id = url.searchParams.get('challenge')
const dailyLink = ref(url.searchParams.has('daily'))
function dismiss() {
  invite.value = undefined
  dailyLink.value = false
  url.searchParams.delete('challenge')
  url.searchParams.delete('daily')
  history.replaceState(history.state, '', url)
}

async function load(challenge: string | null) {
  busy.value = true
  error.value = ''
  try {
    const path = challenge === null ? '/api/daily' : '/api/challenges/' + encodeURIComponent(challenge)
    const response = await fetch(path, { signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) })
    if (!response.ok) {
      error.value = response.status === 404 ? 'That challenge has expired or the link is incomplete.' : 'Couldn’t load the quiz. Try again later.'
      return
    }
    const data = await response.json() as Daily | Challenge
    if (props.disabled || request.signal.aborted) return
    if ('day' in data) {
      if (data.cards.length !== 10) throw new Error()
      dismiss()
      emit('play', new Solo(false, undefined, data.cards.map(c => sample([c], 1)[0]), undefined, { kind: 'daily', day: data.day, practice: daily.value?.day === data.day }))
    } else invite.value = data
  } catch {
    error.value = 'Couldn’t load the quiz. Check your connection and try again.'
  } finally { busy.value = false }
}

if (id !== null) {
  if (/^[a-f0-9-]{36}$/.test(id)) void load(id)
  else error.value = 'This challenge link looks incomplete.'
}

function accept() {
  const quiz = invite.value!
  dismiss()
  emit('play', new Solo(quiz.seconds, undefined, quiz.cards.map(c => sample([c], 1)[0]), undefined,
    { kind: 'challenge', target: quiz.score, points: quiz.points }))
}
</script>

<template>
  <section class="social">
    <div v-if="invite" class="invite">
      <h2><Swords/> Beat {{ invite.points !== undefined ? invite.points + ' points' : invite.score + '/' + invite.cards.length }}</h2>
      <p v-if="invite.points !== undefined">Your friend got {{ invite.score }}/{{ invite.cards.length }} right.</p>
      <p>Same questions, shuffled choices · {{ invite.seconds ? invite.seconds+'s each' : 'No timer' }}</p>
      <p v-if="invite.points !== undefined">100 points per correct answer plus up to 100 more for speed in the first {{ invite.seconds || 15 }} seconds.</p>
      <button class="wide mint" :disabled="disabled" data-testid="challenge-accept" @click="accept">Take the challenge</button>
      <button class="bare" @click="dismiss">Maybe later</button>
    </div>
    <p v-if="dailyLink">{{ done ? 'You’ve completed today’s Daily Naija. Replay for practice or share your grid from My stats.' : 'Everyone plays the same 10 questions today. Only your first score counts.' }}</p>
    <div class="row">
      <button class="daily" :disabled="disabled || busy" data-testid="daily" @click="load(null)">
        <CalendarDays/><span>Daily Naija<small>{{ busy ? 'Loading…' : done ? 'Practice' : '10 questions' }}{{ streak ? ' · 🔥 '+streak : '' }}</small></span>
      </button>
      <button aria-haspopup="dialog" class="stats" :disabled="disabled || busy" @click="stats?.showModal()"><ChartNoAxesColumn/> My stats</button>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <dialog v-backdrop ref="stats" aria-labelledby="stats-title" @close="confirmReset=false">
      <div class="sheet-heading">
        <button class="small close" aria-label="Close stats" @click="stats?.close()"><X/></button>
        <h2 id="stats-title">My stats</h2>
      </div>
      <div class="sheet-content">
        <p>{{ saved ? 'Only on this device' : 'Storage unavailable · this session only' }} · Includes practice</p>
        <div class="metrics">
          <span><b>{{ progress.games }}</b>Quizzes</span>
          <span><b>{{ accuracy(progress.answers) }}%</b>Accuracy</span>
          <span><b>{{ progress.best }}</b>Best run</span>
        </div>
        <p>{{ progress.answers.right }} of {{ progress.answers.total }} right. Best run counts consecutive correct answers in one quiz.</p>
        <h3>Daily Naija</h3>
        <p>🔥 {{ streak }} days · Best {{ daily?.best ?? 0 }} · Resets at midnight in Lagos. Only your first score counts.</p>
        <ScoreShare v-if="done" :daily="daily"/>
        <template v-if="ranks.length">
          <h3>Categories</h3>
          <p v-if="ranks[0].rate!==ranks.at(-1)?.rate">Strongest · <b>{{ ranks[0].name }}</b><br>To practise · <b>{{ ranks.at(-1)?.name }}</b></p>
          <div v-for="item in ranks" :key="item.name" class="rank">
            <span>{{ item.name }}</span> <b>{{ item.right }}/{{ item.total }} · {{ item.rate }}%</b>
          </div>
        </template>
        <AnswerReview v-if="progress.last" :review="progress.last.review" :progress="progress" title="Last quiz" @retry="emit('retry', $event)"/>
        <AnswerReview v-if="progress.live && progress.live.id!==progress.last?.id" :review="progress.live.review" :progress="progress" title="Last live room" @retry="emit('retry', $event)"/>
        <template v-if="progress.games">
          <button v-if="!confirmReset" class="bare" @click="confirmReset=true">Clear my stats</button>
          <div v-else>
            <p>Delete your scores, streaks and recaps on this device?</p>
            <div class="row">
              <button class="small" @click="confirmReset=false">Cancel</button>
              <button class="small peach" @click="confirmReset=false; emit('reset')">Delete stats</button>
            </div>
          </div>
        </template>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.social { min-width:0 }
.row,.metrics,.rank { display:flex; align-items:stretch; gap:.65rem; flex-wrap:wrap }
.row button { font-size:.94rem; padding:.55rem; flex:1 0 auto }
.daily { background:#ffda46; text-align:left }
.daily small { display:block; font-weight:600 }
.stats { background:var(--paper) }
.invite { background:var(--lilac); padding:1rem; border:var(--line); border-radius:18px; margin-bottom:1rem }
.invite button:last-child { margin:.25rem auto 0; min-height:38px }
.metrics span { flex:1; padding:.6rem .3rem; border-radius:12px; background:var(--mint); text-align:center; font-size:.85rem }
.metrics span:nth-child(2) { background:#ffda46 }
.metrics span:last-child { background:var(--lilac) }
.metrics b { display:block; font:800 1.55rem var(--display) }
.rank { justify-content:space-between; border-bottom:1px solid #211d3126; padding:.35rem 0 }
.rank b { white-space:nowrap }
.review { margin:1.2rem 0 }
h3 { margin-bottom:.35rem }
p { margin:.55rem 0 1rem }
</style>
