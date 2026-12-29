<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Check, Timer, X } from '@lucide/vue'
import type { State } from '../shared/protocol.ts'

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
    <small v-if="reveal && game.question.source === 'naija' && game.reference?.startsWith('https://')" class="credit">
      Naija edition · <a :href="game.reference" target="_blank" rel="noopener noreferrer">View question source</a>
    </small>
    <small v-if="game.question.source === 'trivia'" class="credit">
      Question by <a href="https://the-trivia-api.com/" target="_blank" rel="noopener">The Trivia API</a>
      (<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>).
      Formatted for QuizBolt with shuffled answers.
    </small>
  </div>
</template>
