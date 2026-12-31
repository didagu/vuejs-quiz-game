<script setup lang="ts">
import { useSounds } from './sounds.ts'
import { useSheetViewport } from './useSheetViewport.ts'
import { computed, ref, watch, nextTick, onScopeDispose } from 'vue'
import { ArrowRight, ArrowLeft, DoorOpen, Plus, SlidersHorizontal, Trophy, UserRound, Users, Zap } from '@lucide/vue'
import SiteInfo, { type Section } from './SiteInfo.vue'
import SiteLinks from './SiteLinks.vue'
import QuizHeader from './QuizHeader.vue'
import QuizRound from './QuizRound.vue'
import PartySettings from './PartySettings.vue'
import PartyRound from './PartyRound.vue'
import { resultTitle } from './results.ts'
import NearbyHost from './NearbyHost.vue'
import NearbyRooms from './NearbyRooms.vue'
import RoomInvite from './RoomInvite.vue'
import RoomControls from './RoomControls.vue'
import RoomLeaderboard from './RoomLeaderboard.vue'
import QuizSetup from './QuizSetup.vue'
import { defaultSettings, parseSettings, type QuizSettings } from '../shared/settings.ts'
import Mascot from './Mascot.vue'
import AnswerReview from './AnswerReview.vue'
import ScoreShare from './ScoreShare.vue'
import SocialHome from './SocialHome.vue'
import { useProgress } from './useProgress.ts'
import { challengeOutcome, retryCards, type Result } from './progress.ts'
import { Solo, useSolo } from './solo.ts'
import { useRoom } from './room.ts'

const { room, partyRoom, editingParty, error, busy, offline, remaining, enter, send, leave, answer, configure, start } = useRoom()
const mode = ref<'create' | 'join'>()
const name = ref('')
const code = ref('')
const invite = new URL(location.href)
const requested = invite.searchParams.get('room')?.trim().toUpperCase()
const switchRoom = ref<HTMLDialogElement>()
if (requested !== undefined) {
  invite.searchParams.delete('room')
  history.replaceState(history.state, '', invite)
  // Keep the requested code through the initial reconnect. A rejected seat
  // goes straight to Join, while a valid seat belongs to the player until
  // they explicitly choose to leave it.
  const valid = /^[A-Z0-9]{6}$/.test(requested)
  if (valid) code.value = requested
  function resolveInvite() {
    if (!room.value) {
      mode.value = 'join'
      error.value = valid ? '' : 'This invite looks incomplete. Enter the six-character room code.'
    } else if (valid && room.value.code !== requested) {
      nextTick(() => switchRoom.value?.showModal())
    }
  }
  if (offline.value) watch(offline, resolveInvite, { once: true })
  else resolveInvite()
}

function acceptInvite() {
  switchRoom.value?.close()
  leave()
  mode.value = 'join'
}

const { recent, solo, pending, startSolo, cancelSolo, acceptSolo, clearOffer, notice, offer } = useSolo()
onScopeDispose(cancelSolo)
const timed = ref(false)
try { timed.value = localStorage.getItem('quizbolt-solo-timed') === 'true' } catch { /* Optional preference. */ }
watch(timed, value => {
  try { localStorage.setItem('quizbolt-solo-timed', String(value)) } catch { /* Keep the in-memory preference. */ }
})

const game = computed(() => solo.value?.state ?? room.value)
const { progress, saved, complete, resetProgress } = useProgress()
const review = computed(() => game.value?.review as Result[] | undefined)
const run = computed(() => solo.value?.run)
const title = computed(() => run.value?.kind === 'daily' ? (run.value.practice ? 'Naija practice' : 'Daily Naija') :
  run.value?.kind === 'challenge' ? 'Friend challenge' : run.value?.kind === 'retry' ? 'Practice' : 'Solo quiz')
// Live rooms republish the same result on reactions and reconnects.
watch(() => {
  const state = game.value
  return state?.phase === 'finished' && state.review?.length ? solo.value?.id ?? state.roundId : undefined
}, id => {
  if (id && review.value) complete(review.value, id, !solo.value, run.value)
}, { flush: 'sync' })
function playSocial(quiz: Solo) {
  home()
  solo.value = quiz
}
function retry(review: Result[]) {
  const cards = retryCards(review)
  if (cards.length) playSocial(new Solo(false, undefined, cards, undefined, { kind: 'retry' }))
}
const inRound = computed(() => game.value?.phase === 'question' || game.value?.phase === 'reveal')
const scores = ref<HTMLDialogElement>()
const me = computed(() => game.value?.players.find(p => p.id === game.value?.me))
const onlineCount = computed(() => room.value?.players.filter(p => p.online).length ?? 0)
const activePlayers = computed(() => room.value?.players.filter(p => p.online && !p.spectator).length ?? 0)
const shareOnCreate = ref(false)
const tv = ref(false)
watch(mode, value => { if (value) shareOnCreate.value = false })
watch(mode, () => { tv.value = false })
const reveal = computed(() => game.value?.phase === 'reveal')
const hadCompany = ref(false)
watch(room, state => {
  if (state) mode.value = undefined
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
useSounds(game, timeLeft)

const soloKey = 'quizbolt-custom-solo'
const setup = ref<QuizSettings>()
const editor = ref<InstanceType<typeof QuizSetup>>()
const custom = ref<QuizSettings>()
// Also cover phones wider than the mobile breakpoint when held sideways.
const compact = window.matchMedia('(max-width: 850px), (pointer: coarse) and (max-height: 500px)')
const mobile = ref(compact.matches)
useSheetViewport(mobile)
function updateLayout() { mobile.value = compact.matches }
compact.addEventListener('change', updateLayout)
onScopeDispose(() => compact.removeEventListener('change', updateLayout))

function openSetup() {
  error.value = ''
  if (room.value) {
    setup.value = room.value.settings ?? defaultSettings(true)
    return
  }
  cancelSolo()
  let saved: QuizSettings | undefined
  try {
    saved = parseSettings(JSON.parse(localStorage.getItem(soloKey) ?? 'null'), false)
  } catch { /* Ignore unusable preferences. */ }
  setup.value = saved ?? { ...defaultSettings(false), seconds: 0 }
}

function closeSetup() {
  if (!room.value) cancelSolo()
  error.value = ''
  setup.value = undefined
}

async function applySettings(settings: QuizSettings) {
  if (room.value) {
    configure(settings, () => { setup.value = undefined })
    return
  }
  custom.value = settings
  try { localStorage.setItem(soloKey, JSON.stringify(settings)) } catch { /* Still playable without storage. */ }
  await startSolo(false, settings)
  if (solo.value) setup.value = undefined
}

async function acceptOffer() {
  await acceptSolo()
  if (solo.value) setup.value = undefined
}

function replaySolo() {
  if (!custom.value) return startSolo(timed.value)
  setup.value = custom.value
  cancelSolo()
  return applySettings(custom.value)
}

watch(room, state => {
  if (!state || state.host !== state.me || !['lobby', 'finished'].includes(state.phase)) {
    setup.value = undefined
  }
})

const info = ref<Section>()
const launching = computed(() => !!pending.value || (!!mode.value && busy.value))
function showInfo(section: Section) {
  if (launching.value || playing.value || offline.value) return
  if (!game.value) cancelSolo()
  info.value = section
}
watch(() => !!game.value, active => {
  if (active) info.value = undefined
})

const exit = ref<HTMLDialogElement>()
const playing = computed(() => inRound.value || game.value?.phase === 'countdown')
const confirmExit = computed(() => playing.value || offline.value)
watch([playing, offline], ([active, reconnecting], [wasPlaying, wasReconnecting]) => {
  if (active) info.value = undefined
  else if (!reconnecting && (!game.value || (wasPlaying && !wasReconnecting))) exit.value?.close()
})

function requestExit() {
  if (confirmExit.value) exit.value?.showModal()
  else home()
}

function home() {
  exit.value?.close()
  info.value = undefined
  setup.value = custom.value = undefined
  cancelSolo()
  mode.value = undefined
  leave()
}

// Keep one history entry above Home. A form or setup becomes the game
// when submitted. Back never replays a request or restores a discarded seat.
const page = computed(() => game.value || offline.value ? 'game' : info.value ?? (setup.value ? 'setup' : mode.value))
function markPage() {
  history.pushState({ quizbolt: page.value }, '')
}
watch(page, current => {
  if (!current) {
    if (history.state?.quizbolt) history.back()
  } else if (history.state?.quizbolt) {
    history.replaceState({ quizbolt: current }, '')
  } else markPage()
}, { immediate: true })

function navigate(event: PopStateEvent) {
  if (!page.value) {
    const destination = event.state?.quizbolt
    if (destination === 'create' || destination === 'join') mode.value = destination
    else if (destination === 'setup') openSetup()
    else if (destination === 'About' || destination === 'Credits' || destination === 'Contact') showInfo(destination)
    else if (destination === 'game') history.back()
    return
  }
  if (info.value) {
    if (game.value || mode.value) markPage()
    info.value = undefined
    return
  }
  if (editor.value?.closeSection()) {
    markPage()
    return
  }
  const dialog = document.querySelector<HTMLDialogElement>('dialog[open]:not(.setup)')
  if (dialog || confirmExit.value || (setup.value && room.value)) markPage()
  if (dialog) dialog.close()
  else if (setup.value) {
    if (!room.value || !busy.value || offline.value) closeSetup()
  } else requestExit()
}
window.addEventListener('popstate', navigate)
onScopeDispose(() => window.removeEventListener('popstate', navigate))

watch([() => !!setup.value, mode, info, () => game.value?.roundId, () => game.value?.phase], async (_, [wasEditing]) => {
  await nextTick()
  if (setup.value) return
  if (wasEditing && !inRound.value) {
    const trigger = document.querySelector<HTMLButtonElement>('.setup-trigger')
    if (trigger && !trigger.disabled) {
      trigger.focus()
      return
    }
  }
  if (reveal.value) {
    if (solo.value) document.querySelector<HTMLElement>('.feedback')?.focus({ preventScroll: true })
    return
  }
  document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true })
  window.scrollTo(0, 0)
})
</script>

<template>
  <QuizHeader v-if="!info" v-model:timed="timed" :playing="!!game || offline" :solo="!!solo" :disabled="launching" @leave="requestExit" @credits="showInfo('Credits')"/>
  <SiteInfo v-if="info" :section="info" @back="info=undefined"/>
  <dialog v-backdrop ref="switchRoom" aria-labelledby="switch-title" aria-describedby="switch-description">
    <h2 class="sheet-heading" id="switch-title">Switch rooms?</h2>
    <div class="sheet-content">
      <p id="switch-description">You’re in room {{ room?.code }}. Switching to {{ code }} will give up your current seat.</p>
    </div>
    <div class="tools sheet-actions">
      <button autofocus class="mint" @click="switchRoom?.close()">Stay</button>
      <button class="peach" @click="acceptInvite">Switch rooms</button>
    </div>
  </dialog>
  <dialog v-backdrop ref="exit" aria-labelledby="exit-title" aria-describedby="exit-description">
    <h2 class="sheet-heading" id="exit-title">Leave this {{ solo ? 'quiz' : 'room' }}?</h2>
    <div class="sheet-content">
      <p id="exit-description">{{ solo ? 'Your progress in this quiz will be lost.' : 'You’ll lose your seat. The room clock keeps running for everyone.' }}</p>
    </div>
    <div class="tools sheet-actions">
      <button autofocus class="mint" @click="exit?.close()">Stay</button>
      <button class="peach" @click="home">Leave</button>
    </div>
  </dialog>
  <p v-if="error && !setup && (!mode || game)" role="alert" class="notice">{{ error }}</p>
  <p v-if="offline && !setup" data-testid="offline" role="status" class="notice">Connection lost. Rejoining your room…</p>
  <QuizSetup v-if="setup" ref="editor" :initial="setup" :live="!!room" :mobile="mobile" :busy="!!pending || busy" :offline="offline"
    :recent="room ? (room.recent ?? []) : recent" :notice="room ? error : notice" :available="offer?.cards.length"
    @cancel="closeSetup" @submit="applySettings" @accept="acceptOffer"
    @changed="clearOffer(); error=''"/>
  <main v-if="!info && !game && !offline" class="home">
    <div class="hero">
      <Mascot/>
      <div class="headline">Think fast.<br><span>Play together.</span></div>
      <p>Quick-fire trivia for friends and solo players.</p>
    </div>
    <div v-if="!mode">
      <section class="panel menu">
        <h1 tabindex="-1">Pick a mode</h1>
        <SocialHome :progress="progress" :disabled="launching || !!setup" :saved="saved"
          @play="playSocial" @retry="retry" @reset="resetProgress"/>
        <button class="action mint" data-testid="create" @click="cancelSolo(); mode='create'"><Plus/><span>Create a room<small>Four editions · 2–12 players</small></span><ArrowRight/></button>
        <button class="action lilac" data-testid="join" @click="cancelSolo(); mode='join'"><DoorOpen/><span>Join a room<small>Find nearby or enter a code</small></span><ArrowRight/></button>
        <button class="action peach" data-testid="solo" :disabled="!!pending" @click="error=''; custom=undefined; startSolo(timed)"><UserRound/><span aria-live="polite">{{ pending ? 'Loading questions…' : 'Quick Play' }}<small>Solo · 10 questions · {{ timed ? '15s each' : 'No timer' }}</small></span><ArrowRight/></button>
        <button class="action setup-trigger" data-testid="custom-solo" aria-haspopup="dialog" @click="openSetup"><SlidersHorizontal/><span>Custom solo<small>Explore packs, topics and settings</small></span><ArrowRight/></button>
      </section>
      <SiteLinks :disabled="launching" @open="showInfo"/>
    </div>
    <form v-else class="panel menu" @submit.prevent="enter(name, mode==='join' ? code : undefined, undefined, tv)">
      <button class="bare" type="button" @click="home"><ArrowLeft/> Back</button>
      <h1 tabindex="-1">{{ mode === 'create' ? 'Create a room' : 'Join a room' }}</h1>
      <label>Display name<input data-testid="name" required maxlength="24" :readonly="busy" v-model.trim="name" @input="error=''" autocomplete="nickname" placeholder="Your name"></label>
      <label v-if="mode==='join'">Room code<input data-testid="code" required maxlength="6" minlength="6" :readonly="busy" v-model.trim="code" @input="error=''" :aria-invalid="!!error && !error.includes('name')" :aria-describedby="error ? 'form-error' : undefined" placeholder="ABC123" style="text-transform:uppercase"></label>
      <NearbyRooms v-if="mode==='join'" :disabled="busy" @select="code=$event; error=''"/>
      <label v-else class="tv-toggle"><input data-testid="nearby-create" type="checkbox" v-model="shareOnCreate" :disabled="busy">
        <span>Show this lobby nearby<small>Share your name and room code within about 200 m until the game starts.</small></span>
      </label>
      <label class="tv-toggle"><input type="checkbox" v-model="tv" :disabled="busy" data-testid="spectator"> Use this screen as a TV display</label>
      <small v-if="error" id="form-error" role="alert">{{ error }}</small>
      <button class="mint" data-testid="submit" :disabled="busy || !name">{{ mode === 'create' ? 'Create room' : 'Join room' }}<ArrowRight/></button>
    </form>
  </main>

  <main v-else-if="!info && game" class="play" :data-phase="game.phase" :class="{single: solo, 'in-round': inRound, broadcast: me?.spectator}">
    <div v-if="game.phase !== 'lobby'" class="strip">
      <span><Users v-if="room"/><UserRound v-else/>{{ room ? 'Room ' + room.code : title }}</span>
      <button v-if="room && mobile && inRound" class="bare scores" aria-haspopup="dialog" @click="scores?.showModal()">
        <Trophy/> Scores
      </button>
      <span v-if="me?.spectator">TV display</span>
      <span v-else><Zap fill="#ffda46"/><strong data-testid="score">{{ me?.score }}</strong> pts</span>
    </div>
    <div v-if="alone" class="alone" role="status" data-testid="alone">
      <UserRound/>
      <span v-if="playing">You’re playing alone right now. You can keep going.</span>
      <span v-else>Share the room code so someone can join you.</span>
    </div>
    <section class="panel">
      <RoomInvite v-if="game.phase === 'lobby'" :code="game.code" :online="onlineCount">
        <NearbyHost v-if="room && room.host===room.me && !offline" :key="room.code" :listed="!!room.nearby"
          :disabled="busy" :full="room.players.length>=12" :send="send" :auto="shareOnCreate" @consumed="shareOnCreate=false"/>
      </RoomInvite>
      <div v-else-if="game.phase==='countdown'" class="center" role="status">
        <h1 tabindex="-1">Rematch starts in</h1>
        <strong class="headline" data-testid="rematch">{{ Math.ceil(timeLeft / 1000) || 'Go!' }}</strong>
      </div>
      <div v-else-if="game.phase==='finished'" class="center" data-testid="finished">
        <Trophy class="big" fill="#ffda46"/>
        <h1 tabindex="-1">{{ solo ? 'Quiz complete!' : resultTitle(game) }}</h1>
        <p v-if="game.teams">Blue {{ game.teams[0].score }} · Gold {{ game.teams[1].score }}</p>
        <p v-if="game.coop">{{ game.coop.correct }} of {{ game.coop.attempts }} correct · Target {{ game.coop.goal }}%</p>
        <p v-if="me?.waiting && !game.standings?.some(p=>p.id===game?.me)">You’re in for the next game.</p>
        <p v-else-if="!me?.spectator">You got {{ game.review?.filter(r=>r.status==='correct').length ?? 0 }} out of {{ game.review?.filter(r=>r.status!=='waiting').length ?? game.total }} right.</p>
        <p v-if="run?.kind==='challenge'"><b>{{ challengeOutcome(run, review ?? []) }}</b> Your friend got {{ run.target }}/{{ game.total }} right<span v-if="run.points !== undefined"> for {{ run.points }} points</span>.</p>
        <p v-if="run?.kind==='daily' && run.practice">Practice complete. Your first score and streak stay the same.</p>
        <ScoreShare v-if="run?.kind==='daily' && progress.daily?.day===run.day" :daily="progress.daily"/>
        <ScoreShare v-if="solo && review && run?.kind!=='retry'" :review="review" :seconds="game.duration/1000"/>
        <button v-if="solo && !run" class="mint" data-testid="restart" :disabled="!!pending" @click="replaySolo">{{ pending ? 'Loading questions…' : 'Play again' }} <ArrowRight/></button>
      </div>
      <QuizRound v-else :key="game.roundId" :game="game" :solo="!!solo" :time-left="timeLeft"
        :disabled="busy || offline" @answer="solo ? solo.answer($event) : answer($event)" @next="solo?.next()"/>
      <PartyRound v-if="room && inRound" :room="room" :disabled="busy || offline" @command="send"/>
      <PartySettings v-if="partyRoom && (partyRoom.phase==='lobby' || partyRoom.phase==='finished')" :room="partyRoom" :disabled="(busy && !editingParty) || offline" @command="send"/>
      <RoomControls v-if="room && (room.phase === 'lobby' || room.phase === 'finished')"
        :room="room" :online-count="activePlayers" :disabled="busy || offline"
        @customize="openSetup" @start="start"/>
      <button v-if="game.phase==='finished'" class="bare home-link" @click="home"><ArrowLeft/> Back to home</button>
    </section>
    <dialog v-backdrop v-if="room && mobile && inRound" :key="game.roundId" ref="scores" class="score-sheet" aria-label="Leaderboard">
      <RoomLeaderboard @command="send" class="sheet-content" :room="room" :disabled="busy || offline"/>
      <button autofocus class="wide mint" @click="scores?.close()">Back to quiz
        <span role="timer">{{ reveal ? (game.round===game.total ? 'Results' : 'Next') : 'Time left' }} · {{ Math.ceil(timeLeft / 1000) }}s</span>
      </button>
    </dialog>
    <RoomLeaderboard v-else-if="room" :room="room" :disabled="busy || offline" @command="send"/>
    <div v-if="room?.phase==='lobby' && room.host===room.me" id="lobby-start"/>
    <AnswerReview v-if="review?.length" class="panel" :review="review" :progress="progress" :live="!!room"
      :disabled="busy || offline || !!pending" @retry="retry"/>
    <SiteLinks v-if="game.phase==='finished'" :disabled="launching" @open="showInfo"/>
  </main>
</template>
