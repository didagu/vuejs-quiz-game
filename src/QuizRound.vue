<script setup lang="ts">
import { flagDescription } from './flags.ts'
import { computed, ref, useTemplateRef, watchPostEffect } from 'vue'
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
const explanation = useTemplateRef<HTMLElement>('explanation')
const details = useTemplateRef<HTMLDialogElement>('details')
const hasMore = ref(false)

// Clamping can change after a resize or a web font loads.
watchPostEffect(cleanup => {
  const text = explanation.value
  if (!text) return
  const measure = () => { hasMore.value = text.scrollHeight > text.clientHeight + 1 }
  const observer = new ResizeObserver(measure)
  observer.observe(text)
  measure()
  cleanup(() => observer.disconnect())
})

const seat = computed(() => props.game.players.find(p => p.id === props.game.me))
const watching = computed(() => seat.value?.spectator || seat.value?.waiting)
const locked = computed(() =>
  watching.value || reveal.value || props.game.choice !== null || props.disabled || (!props.solo && !props.timeLeft),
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
  <div v-if="game.question" class="question" :class="{ live: !solo }">
    <div class="meta" :class="{ timed: game.duration }"><span class="tag">{{ game.question.category }}</span> <span>{{ game.round }} / {{ game.total }}</span>
      <span v-if="!reveal && game.duration" class="timer" data-testid="countdown"><Timer/>{{ seconds }}s</span>
      <span v-else-if="!solo && reveal" class="timer" data-testid="reveal-compact">
        <template v-if="game.paused">Paused</template>
        <template v-else>{{ lastRound ? 'Results' : 'Next' }} <ArrowRight/> {{ seconds }}s</template>
      </span>
    </div>
    <div class="track" :class="{revealing: reveal && !solo}" aria-hidden="true">
      <div :style="{width: progress}"/>
    </div>
    <h1 tabindex="-1" data-testid="prompt">{{ game.question.prompt }}</h1>
    <img v-if="game.question.flag" class="question-flag" data-testid="question-flag"
      :src="`/flags/${game.question.flag}.svg`" width="208" height="156" :alt="flagDescription(game.question.flag)">
    <div class="answers">
      <button v-for="(option,i) in game.question.options" :key="i" data-testid="answer" :disabled="locked"
        :class="{mint: reveal && i===game.correct, peach: reveal && game.choice===i && i!==game.correct, lilac: !reveal && game.choice===i}"
        @click="emit('answer', i)">
        <b>
          <Check v-if="reveal ? i===game.correct : i===game.choice" :aria-label="reveal ? 'Correct answer' : 'Selected'"/>
          <X v-else-if="reveal && i===game.choice" aria-label="Incorrect answer"/>
          <template v-else>{{ 'ABCD'[i] }}</template>
        </b>
        <span>{{ option }}</span>
        <small v-if="reveal && game.distribution" class="votes" :aria-label="game.distribution[i] + ' votes'">{{ game.distribution[i] }}</small>
      </button>
    </div>
    <div class="response">
      <div role="status" class="feedback" tabindex="-1">
        <template v-if="reveal">
          <div class="outcome">
            <strong>{{ watching ? 'Answer revealed' : game.choice===game.correct ? 'Correct! +' + (game.points ?? 100) : game.choice===null ? 'Time’s up!' : 'Not quite!' }}</strong>
            <button v-if="hasMore" class="bare more" aria-label="Show full explanation"
              @click="details?.showModal()">More</button>
          </div>
          <span class="sr-only">Answer: {{ game.question.options[game.correct!] }}.</span>
          <div ref="explanation" class="explanation">{{ game.explanation }}</div>
        </template>
        <template v-else-if="seat?.spectator">Answer on your phone · Room {{ game.code }}</template>
        <template v-else-if="seat?.waiting">{{ game.tieBreak ? 'The tied leaders are playing sudden death.' : 'You’re in! Watch this one and play from the next question.' }}</template>
        <template v-else-if="!solo && game.choice===null && disabled">Syncing with the room…</template>
        <template v-else-if="!solo && game.choice===null && !timeLeft">Time’s up. Waiting for the room…</template>
        <template v-else>{{ game.choice===null ? 'Pick one answer to lock it in.' : 'Answer locked. Waiting for the others…' }}</template>
      </div>
      <button v-if="reveal && solo" class="mint advance" data-testid="next" @click="emit('next')">
        {{ lastRound ? 'See results' : 'Next' }} <ArrowRight aria-hidden="true"/>
      </button>
    </div>
    <dialog v-backdrop v-if="reveal && hasMore" ref="details" aria-label="Answer explanation">
      <h2 class="sheet-heading">{{ game.question.options[game.correct!] }}</h2>
      <div class="sheet-content"><p>{{ game.explanation }}</p></div>
      <button class="mint wide" @click="details?.close()">Close</button>
    </dialog>
    <small v-if="game.question.source === 'geography' || game.question.source === 'naija' || game.question.source === 'curated'" class="credit">
      <a v-if="reveal && game.reference?.startsWith('https://')" :href="game.reference"
        target="_blank" rel="noopener noreferrer">View question source</a>
    </small>
  </div>
</template>

<style scoped>
.question {
  --gap: clamp(12px, 2.2svh, 24px);
  --lines: 3;
  --note-size: 16px;
  --note-height: 21px;
}
.meta { display: grid; grid-template-columns: minmax(0, max-content) auto 1fr; white-space: nowrap }
/* Keep the category the same width as the countdown disappears or changes label. */
.meta.timed { grid-template-columns: minmax(0, max-content) auto minmax(4em, 1fr) }
.live .meta { grid-template-columns: minmax(0, max-content) auto minmax(7em, 1fr) }
.tag { white-space: normal; line-height: 1.15; overflow-wrap: anywhere }
.timer { justify-self: end }
.track { margin: calc(var(--gap) * .65) 0 var(--gap); height: 10px }
h1 { font-size: clamp(26px, 3.6svh, 34px); line-height: 1.1 }
.question-flag {
  display: block;
  width: clamp(116px, 20svh, 208px);
  height: auto;
  margin: var(--gap) auto;
  background: white;
  outline: 2px solid var(--ink);
  border-radius: 4px;
  box-shadow: 4px 5px var(--ink);
}
.answers { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin: var(--gap) 0 }
.answers button {
  justify-content: start; text-align: left; line-height: 1.24; font-size: clamp(16px, 2svh, 18px);
  padding: .55rem .7rem; min-height: clamp(62px, 8svh, 80px);
}
.votes { font-size:.82rem; padding:1px 5px; border-radius:8px; background:#211d3115; margin-left:auto }
.answers button span { overflow-wrap: anywhere; min-width: 0 }
.answers button:enabled:is(:hover, :active) { transform: none }
.answers b svg { width: 20px; height: 20px; stroke-width: 3 }
.answers button:nth-child(3) b { background: var(--peach) }
.answers button:nth-child(4) b { background: #ffda46 }
.answers button:is(.mint, .peach, .lilac) b { background: white }
/* The hint and the reveal occupy the same space. Long explanations open in
   a separate reading view, leaving the question and answers in place. */
.response {
  position: relative; display: grid; align-items: center; border-top: 2px solid #211d311a;
  min-height: calc(54px + var(--lines) * var(--note-height));
}
.feedback { font-size: var(--note-size); line-height: var(--note-height); font-weight: 500 }
.outcome { display: flex; align-items: center; gap: .65rem; min-height: 44px; margin-bottom: 8px }
.outcome strong { font-size: 1.12em }
.more { text-decoration: underline; min-width: 44px; min-height: 44px; font-size: .9em }
.explanation {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--lines); overflow: hidden;
}
.advance { position: absolute; top: 2px; right: 0; font-size: 15px; min-height: 44px; padding: 5px 12px }
.advance svg { width: 18px }
.credit { margin-top: 6px; font-size: 13px; line-height: 1.3; min-height: 1.3em }
@media (max-height: 810px) {
  .question { --gap: 13px; --note-size: 15px; --note-height: 19px }
  .answers { gap: 11px }
  .answers button { padding: 8px }
}
@media (min-width: 851px) and (max-height: 720px) {
  .question { --gap: 10px; --lines: 2 }
  .answers button { min-height: 54px; padding: 6px 9px }
  .question-flag { width: 116px }
}
@media (max-width: 850px) {
  .question { --gap: 14px; --note-size: 15px; --note-height: 19px }
  .meta { font-size: 14px; gap: 7px }
  .meta svg { width: 17px; height: 17px }
  .timer { gap: 4px }
  .tag { padding: 4px 8px }
  .track { height: 8px; border-width: 1.5px }
  h1 { font-size: clamp(21px, 2.85svh, 26px) }
  .question-flag { width: clamp(104px, 18svh, 170px) }
  .answers { gap: 10px }
  .answers button { min-height: 54px; font-size: 16px; padding: 7px 9px; border-width: 2px; box-shadow: 2px 3px var(--ink) }
  .answers b { flex-basis: 29px; height: 29px; font-size: 14px }
  .credit { font-size: 12px }
  .advance { border-width: 2px; box-shadow: 2px 3px var(--ink); font-size: 14px; padding: 4px 10px }
}
@media (max-width: 550px) {
  .answers { grid-template-columns: 1fr }
}
@media (max-width: 850px) and (max-height: 825px), (max-width: 380px) {
  .question { --gap: 10px; --lines: 2; --note-size: 14px; --note-height: 18px }
  h1 { font-size: 20px }
  .answers { gap: 8px }
  .answers button { min-height: 46px; padding: 5px 7px; font-size: 15px; gap: 7px; line-height: 1.18 }
  .answers b { flex-basis: 26px; height: 26px }
  .credit { margin-top: 3px; font-size: 11.5px }
}
@media (max-width: 350px) {
  .advance svg { display: none }
}
@media (max-width: 550px) and (max-height: 680px) {
  .question { --gap: 8px }
  h1 { font-size: clamp(18px, 2.8svh, 19px) }
  .answers button { padding-block: 4px }
}
@media (max-width: 550px) and (max-height: 660px) {
  .question { --lines: 1 }
}
</style>
