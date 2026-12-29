<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Check, Timer, X } from '@lucide/vue'
import type { State } from '../shared/protocol.ts'
import { geoPacks } from '../shared/settings.ts'

const props = defineProps<{
  game: State
  solo: boolean
  timeLeft: number
  disabled: boolean
}>()

const emit = defineEmits<{
  answer: [index: number]
  next: []
}>()

const reveal = computed(() => props.game.phase === 'reveal')
const seconds = computed(() => Math.ceil(props.timeLeft / 1000))
const lastRound = computed(() => props.game.round === props.game.total)
const locked = computed(() =>
  reveal.value || props.game.choice !== null || props.disabled || (!props.solo && !props.timeLeft),
)
const progress = computed(() => {
  const { duration, round, total } = props.game
  const fraction = duration && !(props.solo && reveal.value)
    ? props.timeLeft / duration
    : round / total
  return fraction * 100 + '%'
})
</script>

<template>
  <div v-if="game.question" class="question">
    <div class="meta"><span class="tag">{{ game.question.category }}</span> {{ game.round }} / {{ game.total }}
      <span v-if="!reveal && game.duration" class="timer" data-testid="countdown"><Timer/>{{ seconds }}s</span>
      <span v-else-if="!solo && reveal" class="timer" data-testid="reveal-compact">
        {{ lastRound ? 'Results' : 'Next' }} <ArrowRight/> {{ seconds }}s
      </span>
    </div>
    <div class="track" :class="{revealing: reveal && !solo}" aria-hidden="true">
      <div :style="{width: progress}"/>
    </div>
    <h1 tabindex="-1" data-testid="prompt">{{ game.question.prompt }}</h1>
    <img v-if="game.question.flag" class="question-flag" data-testid="question-flag"
      :src="`/flags/${game.question.flag}.svg`" width="208" height="156" alt="National flag to identify">
    <div class="answers">
      <button v-for="(option,i) in game.question.options" :key="i" data-testid="answer" :disabled="locked"
        :class="{mint: reveal && i===game.correct, peach: reveal && game.choice===i && i!==game.correct, lilac: !reveal && game.choice===i}"
        @click="emit('answer', i)">
        <b>{{ 'ABCD'[i] }}</b><span>{{ option }}</span><Check v-if="reveal ? i===game.correct : i===game.choice"/><X v-else-if="reveal && i===game.choice"/>
      </button>
    </div>
    <div role="status" class="feedback" tabindex="-1">
      <template v-if="reveal">
        <strong>{{ game.choice===game.correct ? 'Correct! +100' : game.choice===null ? 'Time’s up!' : 'Not quite!' }}</strong>
        <span class="sr-only">Answer: {{ game.question.options[game.correct!] }}.</span> {{ game.explanation }}
      </template>
      <template v-else>{{ game.choice===null ? 'Pick one answer to lock it in.' : 'Answer locked. Waiting for the others…' }}</template>
    </div>
    <button v-if="reveal && solo" class="mint" data-testid="next" @click="emit('next')">{{ lastRound ? 'See results' : 'Next question' }} <ArrowRight/></button>
    <small v-if="reveal && game.reference?.startsWith('https://')" class="credit">
      {{ game.question.source === 'geography' ? 'Geography' : 'Naija edition' }} ·
      <a :href="game.reference" target="_blank" rel="noopener noreferrer">View question source</a>
      <template v-if="game.question.source === 'geography' && game.question.category !== geoPacks.nigeria">
        · <a href="https://github.com/mledoze/countries" target="_blank" rel="noopener">Countries</a>
        (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL</a>)
      </template>
    </small>
    <small v-if="game.question.source === 'trivia'" class="credit">
      Question by <a href="https://the-trivia-api.com/" target="_blank" rel="noopener">The Trivia API</a>
      (<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>).
      Formatted for QuizBolt with shuffled answers.
    </small>
  </div>
</template>

<style scoped>
.question-flag {
  display: block;
  width: clamp(128px, 23vh, 208px);
  height: auto;
  margin: 1.2rem auto;
  background: white;
  outline: 2px solid var(--ink);
  border-radius: 4px;
  box-shadow: 4px 5px var(--ink);
}
</style>
