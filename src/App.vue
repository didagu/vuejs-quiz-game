<script setup lang="ts">
import { computed, ref, watch, nextTick, onScopeDispose } from 'vue'
import { ArrowRight, ArrowLeft, Check, CircleHelp, Copy, Crown, DoorOpen, LogOut, Plus, SlidersHorizontal, Timer, Trophy, UserRound, Users, X, Zap } from '@lucide/vue'
import QuizSetup from './QuizSetup.vue'
import { defaultSettings, describeSettings, parseSettings, type QuizSettings } from '../shared/settings.ts'
import GameSettings from './GameSettings.vue'
import Mascot from './Mascot.vue'
import { useSolo } from './solo.ts'
import { useRoom } from './room.ts'

const { room, error, busy, offline, remaining, enter, leave, answer, configure, start } = useRoom()
const mode = ref<'create' | 'join'>()
const name = ref('')
const code = ref('')
const { solo, pending, startSolo, cancelSolo, acceptSolo, clearOffer, notice, offer } = useSolo()
onScopeDispose(cancelSolo)
const timed = ref(localStorage.getItem('quizbolt-solo-timed') === 'true')
watch(timed, value => localStorage.setItem('quizbolt-solo-timed', String(value)))
const game = computed(() => solo.value?.state ?? room.value)
const me = computed(() => game.value?.players.find(p => p.id === game.value?.me))
const onlineCount = computed(() => room.value?.players.filter(p => p.online).length ?? 0)
const leaders = computed(() => room.value?.players.filter(p => p.score === room.value?.players[0].score) ?? [])
const reveal = computed(() => game.value?.phase === 'reveal')
const hadCompany = ref(false)
watch(room, state => {
  if (!state) hadCompany.value = false
  else if (onlineCount.value > 1 || state.players.length > 1) hadCompany.value = true
})
const alone = computed(() => room.value && !offline.value && onlineCount.value === 1 &&
  (room.value.phase !== 'lobby' || hadCompany.value))

const soloRemaining = ref(0)
watch(() => solo.value?.state.phase === 'question' && solo.value.state.deadline, (deadline, _, cleanup) => {
  if (!deadline) return
  function tick() {
    soloRemaining.value = Math.max(0, Number(deadline) - performance.now())
    solo.value?.expire()
  }
  tick()
  const interval = setInterval(tick, 100)
  cleanup(() => clearInterval(interval))
})
const timeLeft = computed(() => solo.value ? soloRemaining.value : remaining.value)
const seconds = computed(() => Math.ceil(timeLeft.value / 1000))
const lastRound = computed(() => game.value?.round === game.value?.total)
const help = ref<HTMLDialogElement>()
const copied = ref(false)
const locked = computed(() => reveal.value || game.value?.choice !== null || busy.value || offline.value || (!!room.value && !remaining.value))

const soloKey = 'quizbolt-custom-solo'
const setup = ref<QuizSettings>()
const custom = ref<QuizSettings>()
const roomSettings = computed(() => room.value?.settings ?? defaultSettings(true))
const short = computed(() => room.value?.available !== undefined && room.value.available < roomSettings.value.count)

function openSetup() {
  error.value = ''
  if (room.value) {
    setup.value = roomSettings.value
    return
  }
  cancelSolo()
  let saved: QuizSettings | undefined
  try {
    saved = parseSettings(JSON.parse(localStorage.getItem(soloKey) ?? 'null'), false)
  } catch { /* Ignore unusable preferences. */ }
  setup.value = saved ?? { ...defaultSettings(false), seconds: timed.value ? 15 : 0 }
}

function closeSetup() {
  if (!room.value) cancelSolo()
  error.value = ''
  setup.value = undefined
}

async function applySettings(settings: QuizSettings) {
  if (room.value) {
    configure(settings)
    return
  }
  custom.value = settings
  try { localStorage.setItem(soloKey, JSON.stringify(settings)) } catch { /* Still playable without storage. */ }
  await startSolo(false, settings)
  if (solo.value) setup.value = undefined
}

function replaySolo() {
  if (!custom.value) return startSolo(timed.value)
  setup.value = custom.value
  cancelSolo()
  return applySettings(custom.value)
}

watch(busy, waiting => {
  if (!waiting && room.value && setup.value && !error.value && !offline.value) setup.value = undefined
})
watch(room, state => {
  if (state && (state.host !== state.me || !['lobby', 'finished'].includes(state.phase))) setup.value = undefined
})

function home() {
  setup.value = custom.value = undefined
  cancelSolo()
  mode.value = undefined
  copied.value = false
  leave()
}
async function copyCode() {
  try {
    await navigator.clipboard.writeText(room.value!.code)
    copied.value = true
    setTimeout(() => copied.value = false, 2000)
  } catch {
    error.value = 'Select the room code to copy it manually.'
  }
}
watch(() => [!!setup.value, mode.value, game.value?.roundId, game.value?.phase].join('/'), async () => {
  await nextTick()
  if (reveal.value) {
    if (solo.value) document.querySelector<HTMLElement>('.feedback')?.focus()
    return
  }
  document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
})
</script>

<template>
  <header>
    <div class="brand"><img src="/bolt.svg" alt="">QuizBolt</div>
    <button v-if="game || offline" class="small" @click="home"><LogOut/> Leave {{ solo ? 'quiz' : 'room' }}</button>
    <div v-else class="tools">
      <GameSettings v-model:timed="timed"/>
      <button class="small" @click="help?.showModal()"><CircleHelp/> How to play</button>
    </div>
  </header>
  <dialog ref="help" aria-labelledby="instructions">
    <button class="small close" aria-label="Close instructions" @click="help?.close()"><X/></button>
    <h2 id="instructions">How to play</h2>
    <p><b>With friends</b> · Create a room and give friends the six-character code. Open a second tab to try it together. The host starts when at least two players are online.</p>
    <p>The host can choose the length, timer and topics. Each round ends when everyone answers or time runs out. Correct answers earn 100 points. A tie means a shared win.</p>
    <p><b>Solo</b> · Quick Play gives you ten questions with an optional 15-second timer. Customize a quiz to choose the length, timer and topics. Select an answer to see the correct one, then move on when ready.</p>
  </dialog>
  <p v-if="error && !setup" role="alert" class="notice">{{ error }}</p>
  <p v-if="offline" data-testid="offline" role="status" class="notice">Connection lost. Rejoining your room…</p>
  <QuizSetup v-if="setup" :initial="setup" :live="!!room" :busy="!!pending || busy || offline"
    :notice="room ? error : notice" :available="offer?.cards.length"
    @cancel="closeSetup" @submit="applySettings" @accept="acceptSolo(); setup=undefined"
    @changed="clearOffer(); error=''"/>
  <main v-else-if="!game && !offline" class="home">
    <div class="hero">
      <Mascot/>
      <div class="headline">Think fast.<br><span>Play together.</span></div>
      <p>Quick-fire trivia for friends and solo players.</p>
    </div>
    <section v-if="!mode" class="panel menu">
      <h1 tabindex="-1">Pick a mode</h1>
      <button class="action mint" data-testid="create" @click="cancelSolo(); mode='create'"><Plus/><span>Create a room<small>Host a game for 2–12 players</small></span><ArrowRight/></button>
      <button class="action lilac" data-testid="join" @click="cancelSolo(); mode='join'"><DoorOpen/><span>Join a room<small>Enter a friend's room code</small></span><ArrowRight/></button>
      <button class="action peach" data-testid="solo" :disabled="!!pending" @click="error=''; custom=undefined; startSolo(timed)"><UserRound/><span aria-live="polite">{{ pending ? 'Loading questions…' : 'Quick Play' }}<small>Solo · 10 questions · {{ timed ? '15s each' : 'No timer' }}</small></span><ArrowRight/></button>
      <button class="action" data-testid="custom-solo" @click="openSetup"><SlidersHorizontal/><span>Custom solo<small>Choose topics, difficulty and timer</small></span><ArrowRight/></button>
    </section>
    <form v-else class="panel menu" @submit.prevent="enter(name, mode==='join' ? code : undefined)">
      <button class="bare" type="button" @click="home"><ArrowLeft/> Back</button>
      <h1 tabindex="-1">{{ mode === 'create' ? 'Create a room' : 'Join a room' }}</h1>
      <label>Display name<input data-testid="name" required maxlength="24" v-model.trim="name" autocomplete="nickname" placeholder="Your name"></label>
      <label v-if="mode==='join'">Room code<input data-testid="code" required maxlength="6" minlength="6" v-model.trim="code" placeholder="ABC123" style="text-transform:uppercase"></label>
      <button class="mint" data-testid="submit" :disabled="busy || !name">{{ mode === 'create' ? 'Create room' : 'Join room' }}<ArrowRight/></button>
    </form>
  </main>

  <main v-else-if="game" class="play" :data-phase="game.phase" :class="{single: solo}">
    <div class="strip">
      <span><Users v-if="room"/><UserRound v-else/>{{ room ? 'Room ' + room.code : 'Solo quiz' }}</span>
      <span v-if="game.phase !== 'lobby'"><Zap fill="#ffda46"/><strong data-testid="score">{{ me?.score }}</strong> pts</span>
    </div>
    <div v-if="alone" class="alone" role="status" data-testid="alone">
      <UserRound/>
      <span v-if="game.phase==='question' || reveal">You’re playing alone right now. You can keep going.</span>
      <span v-else>You’re the only player connected. You need one more to start.</span>
    </div>
    <section class="panel">
      <div v-if="game.phase==='lobby'" class="center">
        <Users class="big"/>
        <h1 tabindex="-1">Invite your crew</h1>
        <p>Share this room code with friends.</p>
        <button class="copy" @click="copyCode"><span data-testid="room-code">{{ game.code }}</span><Copy v-if="!copied"/><Check v-else/></button>
      </div>
      <div v-else-if="game.phase==='finished'" class="center" data-testid="finished">
        <Trophy class="big" fill="#ffda46"/>
        <h1 tabindex="-1">{{ solo ? 'Quiz complete!' : leaders.length === 1 ? leaders[0].name + ' wins!' : 'Shared victory!' }}</h1>
        <p>You got {{ (me?.score ?? 0) / 100 }} out of {{ game.total }} right.</p>
        <button v-if="solo" class="mint" data-testid="restart" :disabled="!!pending" @click="replaySolo">{{ pending ? 'Loading questions…' : 'Play again' }} <ArrowRight/></button>
      </div>
      <div v-else-if="game.question" :key="game.roundId" class="question">
        <div class="meta"><span class="tag">{{ game.question.category }}</span> {{ game.round }} / {{ game.total }}
          <span v-if="!reveal && game.duration" class="timer" data-testid="countdown"><Timer/>{{ seconds }}s</span>
          <span v-else-if="room && reveal" class="timer" data-testid="reveal-compact">
            {{ lastRound ? 'Results' : 'Next' }} <ArrowRight/> {{ seconds }}s
          </span>
        </div>
        <div class="track" :class="{revealing: reveal && room}" aria-hidden="true">
          <div :style="{width: (game.duration && !(solo && reveal) ? timeLeft / game.duration : game.round / game.total)*100 + '%'}"/>
        </div>
        <h1 tabindex="-1" data-testid="prompt">{{ game.question.prompt }}</h1>
        <div class="answers">
          <button v-for="(option,i) in game.question.options" :key="i" data-testid="answer" :disabled="locked"
            :class="{mint: reveal && i===game.correct, peach: reveal && game.choice===i && i!==game.correct, lilac: !reveal && game.choice===i}"
            @click="solo ? solo.answer(i) : answer(i)">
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
        <button v-if="reveal && solo" class="mint" data-testid="next" @click="solo.next()">{{ game.round===game.total ? 'See results' : 'Next question' }} <ArrowRight/></button>
        <small v-if="game.question.source === 'trivia'" class="credit">
          Question by <a href="https://the-trivia-api.com/" target="_blank" rel="noopener">The Trivia API</a>
          (<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>).
          Formatted for QuizBolt with shuffled answers.
        </small>
      </div>
      <template v-if="room && ['lobby','finished'].includes(game.phase)">
        <div class="room-settings center">
          <p data-testid="room-settings">{{ describeSettings(roomSettings) }}</p>
          <p v-if="short" role="status">Only {{ game.available }} of {{ roomSettings.count }} questions are ready. The host can shorten the game or change the settings.</p>
          <button v-if="game.me===game.host" class="small" data-testid="custom-live" :disabled="busy || offline" @click="openSetup"><SlidersHorizontal/> Customize quiz</button>
        </div>
        <button v-if="game.me===game.host" class="mint wide" data-testid="start" :disabled="busy || offline || onlineCount<2" @click="start">{{ onlineCount<2 ? 'Waiting for another player' : short ? 'Play ' + game.available + (game.available === 1 ? ' question' : ' questions') : game.phase==='lobby' ? 'Start game' : 'Play again' }}<ArrowRight/></button>
        <p v-else class="center" role="status">Waiting for the host to start…</p>
      </template>
    </section>
    <aside v-if="room" class="panel" data-testid="leaderboard">
      <h2><Trophy fill="#ffda46"/> {{ game.phase==='lobby' ? 'Players' : 'Leaderboard' }}</h2>
      <ol aria-live="polite">
        <li v-for="p in game.players" :key="p.id" :class="{you:p.id===game.me}">
          <b class="avatar">{{ p.name.slice(0,1).toUpperCase() }}</b>
          <div>{{ p.name }}<small v-if="p.id===game.me"> (you)</small>
            <small v-if="!p.online"> · Offline</small>
            <small v-else-if="p.answered && game.phase==='question'"> · Locked</small>
          </div>
          <Crown v-if="game.phase==='lobby' && p.id===game.host" aria-label="Host"/>
          <strong v-if="game.phase!=='lobby'">{{ p.score }}</strong>
        </li>
      </ol>
    </aside>
  </main>
</template>
