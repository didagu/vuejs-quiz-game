<script setup lang="ts">
import { computed, ref } from 'vue'
import { Settings2, X } from '@lucide/vue'
import { avatars, defaultRules, revealOptions, type Command, type Rules, type State, type Team } from '../shared/protocol.ts'

const props = defineProps<{ room: State; disabled: boolean }>()
const emit = defineEmits<{ command: [command: Command] }>()
const dialog = ref<HTMLDialogElement>()
const me = computed(() => props.room.players.find(p => p.id === props.room.me))
const host = computed(() => props.room.host === props.room.me)
const rules = computed(() => props.room.rules ?? defaultRules)
const modes = {classic: 'Classic', teams: 'Teams', coop: 'Together'}
const teams: Team[] = ['Blue','Gold']
function change(values: Partial<Rules>) {
  const next = { ...rules.value, ...values }
  if (next.mode !== 'classic') next.suddenDeath = false
  emit('command', { type: 'rules', rules: next })
}
</script>

<template>
  <div v-if="me" class="party-bar">
    <button v-if="room.phase==='lobby'" class="bare" data-testid="party" @click="dialog?.showModal()">
      <Settings2/> {{ modes[rules.mode] }} · {{ host ? 'Party settings' : 'My seat' }}
    </button>
    <button v-else-if="host" class="bare" data-testid="reopen" :disabled="disabled" @click="emit('command',{type:'reopen'})">Return to lobby</button>
    <span v-if="host">{{ room.players.filter(p=>p.online && p.ready).length }} ready</span>
    <button v-else-if="!me.spectator" class="small ready" :class="{mint:me.ready}" :aria-pressed="!!me.ready" :disabled="disabled"
      data-testid="ready" @click="emit('command',{type:'ready',ready:!me.ready})">
      {{ me.ready ? 'Ready ✓' : room.phase==='finished' ? 'Ready to replay' : 'I’m ready' }}
    </button>
  </div>
  <dialog v-if="room.phase==='lobby' && me" v-backdrop ref="dialog" aria-label="Party settings">
    <div class="sheet-heading">
      <button class="small close" aria-label="Close party settings" @click="dialog?.close()"><X/></button>
      <h2>{{ host ? 'Party settings' : 'My seat' }}</h2>
    </div>
    <div class="sheet-content">
      <fieldset v-if="host" :disabled="disabled">
        <legend>How to play</legend>
        <div class="row">
          <button v-for="(label,mode) in modes" :key="mode" :aria-pressed="rules.mode===mode" @click="change({mode})">{{ label }}</button>
        </div>
        <p v-if="rules.mode==='teams'">Blue vs Gold. Correct answers add points to your team total. Choose sides below.</p>
        <template v-else-if="rules.mode==='coop'">
          <p>Work together to hit a shared accuracy target. Missed turns count too.</p>
          <div class="row">
            <button v-for="goal in [50,70,90]" :key="goal" :aria-pressed="rules.goal===goal" @click="change({goal})">{{ goal }}%</button>
          </div>
        </template>
        <template v-else>
          <p>Tied leaders share the win unless you enable a tie-break.</p>
          <label><input type="checkbox" :checked="rules.suddenDeath" @change="change({suddenDeath:!rules.suddenDeath})"> Sudden death</label>
          <p v-if="rules.suddenDeath">Tied leaders play up to three extra questions when the deck has enough cards.</p>
        </template>
        <p>Correct answers earn 100 points plus up to 100 more for time left.</p>
        <h3>Time to read each answer</h3>
        <div class="row">
          <button v-for="revealSeconds in revealOptions" :key="revealSeconds" :data-testid="`reveal-${revealSeconds}`" :aria-pressed="rules.revealSeconds===revealSeconds"
            @click="change({revealSeconds})">{{ revealSeconds }}s</button>
        </div>
        <p v-if="rules.revealSeconds === 0">Skip answer reveals and review answers after the game.</p>
      </fieldset>
      <fieldset :disabled="disabled">
        <legend>Your seat</legend>
        <label><input type="checkbox" :checked="me.spectator" @change="emit('command',{type:'profile',spectator:!me.spectator})"> TV display · watch without scoring</label>
        <p v-if="me.spectator">Show this screen to the room. Two players must join on their own devices.</p>
        <div v-if="rules.mode==='teams' && !me.spectator" class="row">
          <button v-for="team in teams" :key="team" :aria-pressed="me.team===team" @click="emit('command',{type:'profile',team})">Team {{ team }}</button>
        </div>
        <h3>Pick an avatar</h3>
        <div class="avatars">
          <button v-for="avatar in avatars" :key="avatar" :aria-pressed="me.avatar===avatar" @click="emit('command',{type:'profile',avatar})">{{ avatar }}</button>
        </div>
      </fieldset>
    </div>
    <button class="wide mint" :disabled="disabled" @click="dialog?.close()">Done</button>
  </dialog>
</template>

<style scoped>
.party-bar,.row,label { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
.party-bar { justify-content:space-between; font-size:.9rem; margin-top:8px }
.party-bar .ready:only-child { margin-inline:auto }
.party-bar .bare { text-decoration:underline; min-height:40px }
.party-bar svg { width:18px }
@media (max-width:460px) {
  .party-bar { font-size:.8rem; gap:4px }
  .party-bar .bare { gap:5px }
}
dialog { width: min(94%, 490px); max-height:90dvh }
fieldset { margin: 1rem 0; padding:0; border:none; min-width:0 }
legend { font-weight:800; font-size:1.12rem }
p, h3 { margin:.7rem 0; font-size:.92rem }
.row { margin-top:10px }
.row button,.avatars button { padding:6px; flex:1; border-width:2px; font-size:.93rem; box-shadow:2px 2px }
.avatars { display:grid; grid-template-columns: repeat(6,1fr); gap:7px }
.avatars button { font-size:1.35rem; padding:0; min-width:0 }
[aria-pressed=true] { background:var(--mint) }
input { min-height:0; width:21px; height:21px; margin:0; accent-color:#51409c }
label { flex-wrap:nowrap; font-size:.92rem; cursor:pointer; margin-top:10px }
</style>
