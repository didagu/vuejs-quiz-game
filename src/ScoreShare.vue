<script setup lang="ts">
import { publicOrigin } from './publicUrl.ts'
import { computed, ref } from 'vue'
import { Copy, Share2, Swords } from '@lucide/vue'
import { totalPoints, type Progress, type Result } from './progress.ts'
import { publicCard, type ShareCard } from '../shared/social.ts'

const props = defineProps<{ review?: Result[]; seconds?: number; daily?: Progress['daily'] }>()
const link = ref('')
const busy = ref(false)
const message = ref('')
const native = typeof navigator.share === 'function'
const score = computed(() => props.review?.filter(item => item.status === 'correct').length)
const points = computed(() => totalPoints(props.review ?? []))
const text = computed(() => props.daily
  ? `QuizBolt · Daily Naija 🇳🇬 ${props.daily.day}\n${props.daily.grid}\n${props.daily.score}/10${props.daily.points !== undefined ? ' · ' + props.daily.points + ' points' : ''}\n🔥 ${props.daily.streak}-day streak\n${publicOrigin}/?daily=1`
  : `I scored ${points.value} points on QuizBolt (${score.value}/${props.review?.length} right). Can you beat me?\n${link.value}`)

async function create() {
  if (!props.review || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const cards = props.review.map((item: ShareCard) => ({ ...publicCard(item), proof: item.proof }))
    const response = await fetch('/api/challenges', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ score: score.value, points: points.value, seconds: props.seconds, cards }), signal: AbortSignal.timeout(10000) })
    if (!response.ok) {
      message.value = response.status === 429 ? 'Too many requests. Try again in a minute.' : 'Couldn’t share this quiz. Try again later.'
      return
    }
    const { id } = await response.json()
    link.value = publicOrigin + '/?challenge=' + id
  } catch {
    message.value = 'Couldn’t create a link. Check your connection and try again.'
  } finally { busy.value = false }
}

async function share(useNative: boolean) {
  try {
    if (useNative) await navigator.share({ text: text.value })
    else await navigator.clipboard.writeText(text.value)
    message.value = useNative ? 'Shared!' : 'Copied!'
  } catch (error) {
    if ((error as Error).name !== 'AbortError') message.value = 'Select and copy the text above.'
  }
}
</script>

<template>
  <div class="share">
    <template v-if="daily || link">
      <div v-if="daily" class="grid" aria-label="First daily score">
        <b>{{ daily.grid }}</b>
        <strong>{{ daily.score }}/10<span v-if="daily.points !== undefined"> · {{ daily.points }} points</span></strong>
        <small>First try · {{ daily.day }} · 🔥 {{ daily.streak }} day{{ daily.streak===1 ? '' : 's' }}</small>
      </div>
      <input v-else readonly aria-label="Challenge link" :value="link" @focus="($event.target as HTMLInputElement).select()">
      <div class="buttons">
        <button class="small mint" @click="share(false)"><Copy/> Copy {{ daily ? 'grid' : 'invite' }}</button>
        <a v-if="link" :href="'https://wa.me/?text=' + encodeURIComponent(text)" target="_blank" rel="noopener noreferrer"
          aria-label="Share challenge on WhatsApp"><img :src="'/whatsapp.svg'" width="28" height="28" alt=""></a>
        <button v-if="native" class="small" @click="share(true)"><Share2/> Share</button>
      </div>
      <small v-if="link">Same questions, shuffled choices. Link lasts 7 days.</small>
      <p v-if="message.startsWith('Select')" class="fallback">{{ text }}</p>
    </template>
    <template v-else>
      <button class="small lilac" data-testid="challenge-create" :disabled="busy" @click="create">
        <Swords/> {{ busy ? 'Creating link…' : 'Challenge a friend' }}
      </button>
      <small>Share this quiz and your score for 7 days.</small>
    </template>
    <small role="status">{{ message }}</small>
  </div>
</template>

<style scoped>
.share { text-align:center; margin:.8rem auto; max-width:25rem }
.share button { margin:.35rem auto }
.buttons { display:flex; flex-wrap:wrap; gap:.5rem; justify-content:center }
.buttons button { margin:.5rem 0 }
.buttons a { display:grid; place-items:center; width:46px; height:46px; align-self:center; border-radius:50%; background:#128c4b }
small { display:block }
.grid b { white-space:pre; display:block; font-size:1.15rem }
.fallback { white-space:pre-line; user-select:all; overflow-wrap:anywhere }
</style>
