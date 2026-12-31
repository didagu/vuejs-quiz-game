<script lang="ts">
// Keep one recent-question history per mode across dialog openings.
type Counts = { fresh: number; total: number }
function createCache() {
  return { history: '', pools: new globalThis.Map<string, Counts>() }
}
const availability = { live: createCache(), solo: createCache() }
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import {
  ArrowRight, BookOpen, Brain, Check, Clapperboard, Flag, FlaskConical, Globe,
  GraduationCap, Landmark, Map, MapPin, MessageCircle, Music, RotateCcw, Search, Shuffle, Trophy, Users, Utensils, X,
} from '@lucide/vue'
import SetupPresets from './SetupPresets.vue'
import { curatedPacks, categories, defaultSettings, geoPacks, ngCategories, ngPacks, topics, type QuizSettings } from '../shared/settings.ts'
import PackArt from './PackArt.vue'
import SetupSheet from './SetupSheet.vue'

const props = defineProps<{
  recent: string[]
  initial: QuizSettings
  live: boolean
  mobile: boolean
  busy: boolean
  offline: boolean
  notice: string
  available?: number
}>()
const emit = defineEmits<{
  cancel: []
  submit: [settings: QuizSettings]
  accept: []
  changed: []
}>()

const draft = ref<QuizSettings>({ ...props.initial })
const surface = useTemplateRef<HTMLDialogElement>('surface')
const saving = computed(() => props.live && props.busy && !props.offline)
const disabled = computed(() => props.busy || props.offline)

const originals = computed(() => draft.value.edition === 'curated')
const dynamic = computed(() => !draft.value.edition || draft.value.edition === 'global')
const counts = ref<Counts>()
const failed = ref(false)
const previewGlobal = ref(false)
// Counts describe the pool, independent of game length, timer and replay policy.
// Room status updates also resend the same history in a new array.
const pool = computed(() => {
  const { edition, pack, categories, difficulties, tags } = draft.value
  return JSON.stringify([edition, pack, [...categories].sort(), [...difficulties].sort(), [...tags].sort()])
})
const history = computed(() => JSON.stringify(props.recent))
watch(pool, () => { previewGlobal.value = false })
const liveMode = computed(() => props.live)
watch([pool, history, liveMode, previewGlobal], ([key, recent, isLive], _, cleanup) => {
  const cache = isLive ? availability.live : availability.solo
  if (cache.history !== recent) {
    cache.pools.clear()
    cache.history = recent
  }
  const cacheable = !dynamic.value
  counts.value = cacheable ? cache.pools.get(key) : undefined
  failed.value = false
  if (counts.value || (!cacheable && !previewGlobal.value)) return
  const abort = new AbortController()
  const query = new URLSearchParams({ mode: props.live ? 'live' : 'solo', settings: JSON.stringify(draft.value) })
  const timer = setTimeout(async () => {
    try {
      const response = await fetch('/api/availability?' + query, {
        method: 'POST', body: recent, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5000)]),
      })
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (!Number.isInteger(data.fresh) || !Number.isInteger(data.total)) throw new Error()
      if (abort.signal.aborted) return
      if (cacheable && cache.history === recent) {
        if (cache.pools.size >= 64) cache.pools.delete(cache.pools.keys().next().value!)
        cache.pools.set(key, { fresh: data.fresh, total: data.total })
      }
      counts.value = data
    } catch {
      if (!abort.signal.aborted) failed.value = true
    }
  }, 220)
  cleanup(() => { clearTimeout(timer); abort.abort() })
}, { immediate: true })

const section = ref('')
function closeSection() {
  if (!section.value) return false
  section.value = ''
  return true
}
defineExpose({ closeSection })

function cancel() {
  if (!closeSection() && !saving.value) emit('cancel')
}

onMounted(() => {
  surface.value?.showModal()
  surface.value?.querySelector('h1')?.focus({ preventScroll: true })
})
watch(() => props.mobile, async () => {
  section.value = ''
  await nextTick()
  surface.value?.querySelector('h1')?.focus({ preventScroll: true })
})

const geography = computed(() => draft.value.edition === 'geo')
const geographyPacks = [
  { key: 'world', icon: Shuffle, description: 'Flags, countries and capitals' },
  { key: 'flags', icon: Flag, description: 'Countries and territories' },
  { key: 'countries', icon: Map, description: 'Name the country from its capital' },
  { key: 'capitals', icon: Landmark, description: 'Name the capital of each country' },
  { key: 'nigeria', icon: MapPin, description: 'Match states and capitals' },
] as const

const naija = computed(() => draft.value.edition === 'ng')
const categoryLabels = computed(() => naija.value ? ngCategories : categories)
const categorySummary = computed(() => {
  const { categories, pack } = draft.value
  return categories.map(key => categoryLabels.value[key]).join(', ') || (pack ? 'Choose instead of a pack' : 'Any category')
})
const levels = computed(() => draft.value.difficulties.map(level => level[0].toUpperCase() + level.slice(1)).join(' + '))
const poolUnit = computed(() => {
  if (!geography.value) return ''
  if (draft.value.pack === 'flags') return ' flags'
  return draft.value.pack === 'nigeria' ? ' states' : ' countries'
})
const rulesSummary = computed(() => {
  const { count, seconds, pack } = draft.value
  return [`${count} questions`, seconds ? `${seconds}s each` : 'No timer', originals.value || pack === 'nigeria' ? '' : levels.value || 'Mixed']
    .filter(Boolean).join(' · ')
})
const icons: Record<string, typeof Brain> = {
  arts_and_literature: BookOpen, film_and_tv: Clapperboard, food_and_drink: Utensils,
  general_knowledge: Brain, geography: Globe, history: Landmark, music: Music,
  science: FlaskConical, society_and_culture: Users, sport_and_leisure: Trophy,
  screen: Clapperboard, sport: Trophy, pidgin: MessageCircle, food: Utensils,
  life: Users, books: BookOpen, campus: GraduationCap, places: MapPin, civic: Landmark,
}
const search = ref('')
const topicSearch = useTemplateRef<HTMLInputElement>('topicSearch')
const selectedTopics = useTemplateRef<HTMLDivElement>('selectedTopics')
const limit = ref(12)
watch(search, () => { limit.value = 12 })
const suggestions = [
  'animal:dinosaurs', 'music:pop', 'place:capital-cities', 'science:astronomy',
  'sport:football-soccer', 'topic:video-games', 'event:world-war-ii', 'topic:literature',
]
const matches = computed(() => {
  const query = search.value.trim().toLowerCase()
  const choices = query ? Object.keys(topics) : suggestions
  const found = choices.filter(key => !draft.value.tags.includes(key)
    && topics[key].toLowerCase().includes(query))
  const rank = (name: string) => name === query ? 0 : name.startsWith(query) ? 1 : 2
  return found.sort((a, b) => rank(topics[a].toLowerCase()) - rank(topics[b].toLowerCase()))
})

function change(settings: Partial<QuizSettings>) {
  draft.value = { ...draft.value, ...settings }
  emit('changed')
}

// States have no difficulty. Keep the world selection outside the submitted settings.
let worldLevels: string[] = []
function selectGeographyPack(pack: keyof typeof geoPacks) {
  if (pack === draft.value.pack) return
  if (draft.value.pack !== 'nigeria') worldLevels = draft.value.difficulties
  change({ pack, difficulties: pack === 'nigeria' ? [] : worldLevels })
}

function selectEdition(edition: NonNullable<QuizSettings['edition']>) {
  if (edition === (draft.value.edition ?? 'global')) return
  search.value = ''
  change({
    edition, categories: [], tags: [],
    pack: edition === 'geo' ? 'world' : edition === 'curated' ? 'family' : undefined,
    difficulties: edition === 'curated' || edition === 'geo' || geography.value ? [] : draft.value.difficulties,
  })
}

function loadPreset(item: QuizSettings) {
  worldLevels = []
  draft.value = { ...item }
  search.value = ''
  surface.value?.querySelector('.setup-body')?.scrollTo(0, 0)
  emit('changed')
}

function reset() {
  search.value = ''
  draft.value = defaultSettings(props.live)
  surface.value?.querySelector('.setup-body')?.scrollTo(0, 0)
  emit('changed')
}

async function toggle(field: 'categories' | 'difficulties' | 'tags', key: string) {
  const values = draft.value[field]
  const removing = values.includes(key)
  const next = removing ? values.filter(v => v !== key) : [...values, key]
  change(field === 'categories' ? { categories: next, pack: undefined } : { [field]: next })
  if (field !== 'tags') return

  search.value = ''
  await nextTick()
  if (removing) topicSearch.value?.focus()
  else selectedTopics.value?.querySelector<HTMLButtonElement>('button:last-child')?.focus()
}
</script>

<template>
  <dialog v-backdrop ref="surface" class="setup" data-testid="quiz-setup"
    :aria-labelledby="section ? 'sheet-title' : 'setup-title'" @cancel.prevent="cancel">
    <div v-show="!section" class="panel">
      <div class="setup-heading sheet-heading">
        <h1 id="setup-title" tabindex="-1">{{ live ? 'Room settings' : mobile ? 'Custom solo' : 'Set up your solo quiz' }}</h1>
        <button class="bare reset" data-testid="setup-reset" :disabled="disabled" @click="reset"><RotateCcw/> Reset</button>
        <button class="bare dismiss" :data-testid="mobile ? 'setup-cancel' : undefined"
          aria-label="Close settings" :disabled="saving" @click="cancel"><X/></button>
      </div>
      <div class="setup-body" :class="{ 'sheet-content': mobile && !section }">
        <fieldset :disabled="disabled" :class="{ geography: geography || originals }">
          <section class="editions">
            <h2 v-if="!mobile">Edition</h2>
            <div class="row" role="group" aria-label="Edition">
              <button data-testid="edition-global" :aria-pressed="dynamic" @click="selectEdition('global')">
                <Globe v-if="!mobile"/> Global
              </button>
              <button data-testid="edition-ng" :aria-pressed="naija" @click="selectEdition('ng')">
                <span class="flag" aria-hidden="true"></span> Naija
              </button>
              <button data-testid="edition-geo" :aria-pressed="geography" @click="selectEdition('geo')">
                <Map v-if="!mobile"/> Geography
              </button>
              <button data-testid="edition-curated" :aria-pressed="originals" @click="selectEdition('curated')">Originals</button>
            </div>
          </section>
          <section v-if="originals" class="packs">
            <h2>Originals <small>Pick a pack</small></h2>
            <div class="chips">
              <button v-for="(label, key) in curatedPacks" :key="key" class="small" :data-testid="'pack-' + key"
                :aria-pressed="draft.pack === key" @click="change({ pack: key })">{{ label }}</button>
            </div>
          </section>
          <section v-if="geography" class="packs">
            <h2 v-if="!mobile">Geography packs <small>Pick one</small></h2>
            <div class="geo-packs" role="group" aria-label="Geography packs">
              <button v-for="{ key, icon, description } in geographyPacks" :key="key" :data-testid="'pack-' + key"
                :aria-pressed="draft.pack === key" @click="selectGeographyPack(key)">
                <PackArt v-if="mobile" :pack="key"/>
                <component v-else :is="icon" aria-hidden="true"/>
                <span>{{ geoPacks[key] }} <small :class="{ 'sr-only': mobile && key !== 'world' && key !== 'flags' }">{{ description }}</small></span>
                <Check v-if="draft.pack === key" class="tick" aria-hidden="true"/>
              </button>
            </div>
          </section>
          <SetupSheet v-if="naija" v-model:active="section" kind="packs" title="Quick packs" :mobile="mobile" :busy="disabled"
            :summary="draft.pack ? ngPacks[draft.pack] : 'No pack selected'">
            <section class="packs">
              <h2 v-if="!mobile">Quick packs <small>Pick a pack or choose your own categories below</small></h2>
              <small v-else>Choosing a pack replaces your category selection.</small>
              <div class="chips">
                <button v-for="(name, key) in ngPacks" :key="key" class="small" :data-testid="'pack-' + key"
                  :aria-pressed="draft.pack === key" @click="change({ pack: key, categories: [] })">{{ name }}</button>
              </div>
            </section>
          </SetupSheet>
          <SetupSheet v-model:active="section" kind="rules" title="Game settings" :mobile="mobile" :busy="disabled" :summary="rulesSummary">
            <div class="rules">
              <section>
                <h2>Questions</h2>
                <div class="row">
                  <button v-for="n in [5, 10, 15, 20]" :key="n" :data-testid="'count-' + n"
                    :aria-pressed="draft.count === n" @click="change({ count: n })">{{ n }}</button>
                </div>
              </section>
              <section>
                <h2>Time per question</h2>
                <div class="row">
                  <button v-for="s in live ? [10, 15, 30, 60] : [0, 10, 15, 30, 60]" :key="s"
                    :data-testid="'seconds-' + s" :aria-pressed="draft.seconds === s"
                    @click="change({ seconds: s })">{{ s ? s + 's' : 'Off' }}</button>
                </div>
              </section>
              <section v-if="!originals && draft.pack !== 'nigeria'">
                <h2>Difficulty</h2>
                <div class="row levels">
                  <button data-testid="difficulty-mixed" :aria-pressed="!draft.difficulties.length"
                    @click="change({ difficulties: [] })">Mixed</button>
                  <button v-for="level in ['easy', 'medium', 'hard']" :key="level" :data-testid="'difficulty-' + level"
                    :aria-pressed="draft.difficulties.includes(level)" @click="toggle('difficulties', level)">{{ level }}</button>
                </div>
              </section>
            </div>
          </SetupSheet>
          <SetupSheet v-if="!geography && !originals" v-model:active="section" kind="categories" title="Categories" :mobile="mobile" :busy="disabled" :summary="categorySummary">
            <section>
              <h2 v-if="!mobile">Categories <small>Pick one or more</small></h2>
              <small v-else>Pick one or more. {{ naija ? 'Choosing categories replaces your pack.' : '' }}</small>
              <div class="cards">
                <button data-testid="category-any" :aria-pressed="!draft.categories.length && !draft.pack"
                  @click="change({ categories: [], pack: undefined })"><Shuffle/> Any category</button>
                <button v-for="(name, key) in categoryLabels" :key="key" :data-testid="'category-' + key"
                  :aria-pressed="draft.categories.includes(key)" @click="toggle('categories', key)">
                  <component :is="icons[key] || Brain"/>{{ name }}
                  <Check v-if="draft.categories.includes(key)" class="tick"/>
                </button>
              </div>
            </section>
          </SetupSheet>
          <section v-if="dynamic" class="topics">
            <SetupSheet v-model:active="section" kind="topics" title="Topics" :mobile="mobile" :busy="disabled"
              :summary="draft.tags.map(key => topics[key]).join(', ') || 'Optional · Choose up to 3'">
              <template #detail><small>Optional · {{ draft.tags.length }} of 3</small></template>
              <template #filter>
                <h2 v-if="!mobile">Topics <small>Optional · {{ draft.tags.length }} of 3</small></h2>
                <label v-if="draft.tags.length < 3">
                  <Search/>
                  <input ref="topicSearch" v-model="search" type="search" aria-label="Search topics" data-testid="topic-search"
                    placeholder="Search topics" @keydown.esc="if (search) { $event.preventDefault(); search = '' }">
                </label>
              </template>
              <div v-if="draft.tags.length" ref="selectedTopics" class="chips">
                <button v-for="key in draft.tags" :key="key" class="small" aria-pressed="true"
                  :data-testid="'topic-' + key" @click="toggle('tags', key)">{{ topics[key] }} <X/></button>
              </div>
              <div v-if="draft.tags.length < 3" class="chips results">
                <button v-for="key in matches.slice(0, limit)" :key="key" class="small" aria-pressed="false"
                  :data-testid="'topic-' + key" @click="toggle('tags', key)">{{ topics[key] }}</button>
                <button v-if="matches.length > limit" class="small lilac" data-testid="topics-more"
                  @click="limit += 12">Show more</button>
                <small v-if="!matches.length" role="status">No matching topics. Try another search.</small>
              </div>
            </SetupSheet>
          </section>
          <SetupPresets :live="live" :draft="draft" @load="loadPreset"/>
        </fieldset>
      </div>
      <div class="setup-footer">
        <div class="availability">
          <div>
            <span role="status" data-testid="availability">
              <button v-if="dynamic && !previewGlobal" type="button" class="bare preview-global" data-testid="check-availability"
                :disabled="disabled" @click="previewGlobal=true">Check available questions</button>
              <template v-else-if="counts">
                {{ counts.fresh }} fresh · {{ counts.total }} {{ dynamic ? 'in this batch' : 'total' }}{{ poolUnit }}
                <template v-if="!counts.total"> · Change filters</template>
                <template v-else-if="counts.fresh < draft.count">
                  · {{ draft.freshOnly ? counts.fresh ? 'Shorter game' : 'Allow repeats or change filters' :
                    counts.total < draft.count ? 'Shorter game' : 'Includes repeats' }}
                </template>
              </template>
              <template v-else>{{ failed ? 'Counts unavailable. Try playing.' : 'Checking questions…' }}</template>
            </span>
            <template v-if="geography && draft.pack !== 'nigeria'">
              <button v-if="levels" class="bare clear-levels" type="button" data-testid="clear-levels"
                :disabled="disabled" @click="change({ difficulties: [] })">{{ levels }} · Clear difficulty</button>
              <span v-else> · Mixed</span>
            </template>
          </div>
          <label><input type="checkbox" data-testid="fresh-only" :disabled="disabled" :checked="!!draft.freshOnly"
            @change="change({ freshOnly: !draft.freshOnly })"/> Fresh only</label>
        </div>
        <p v-if="offline" data-testid="offline" role="status" class="notice">Connection lost. Rejoining your room…</p>
        <p v-else-if="notice" class="notice" data-testid="setup-notice" role="alert">{{ notice }}</p>
        <div class="actions">
          <button v-if="!mobile" class="cancel" data-testid="setup-cancel" :disabled="saving" @click="emit('cancel')">Cancel</button>
          <span v-if="!mobile && !available" class="summary">{{ rulesSummary }}</span>
          <button v-if="!live && available" class="lilac" data-testid="setup-accept" :disabled="disabled"
            @click="emit('accept')">Play {{ available }} {{ available === 1 ? 'question' : 'questions' }}</button>
          <button class="mint" data-testid="setup-submit" :disabled="disabled || (!!counts && !dynamic && (!counts.total || (!!draft.freshOnly && !counts.fresh)))" @click="emit('submit', { ...draft })">
            {{ offline ? 'Reconnecting…' : busy ? (live ? 'Saving…' : 'Loading questions…') : live ? 'Apply settings' : 'Play quiz' }} <ArrowRight/>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
@media not ((max-width: 850px) or ((pointer: coarse) and (max-height: 500px))) {
  dialog.setup {
    width: min(1000px, 94vw); max-width: none; max-height: none; padding: 0; overflow: hidden;
  }
  dialog.setup::backdrop { background: #211d3199; backdrop-filter: blur(3px) }
  dialog .panel {
    display: grid; grid-template-rows: auto minmax(0, 1fr) auto; max-height: calc(100dvh - 56px);
    border: 0; padding: 0; box-shadow: none; animation: none;
  }
  dialog .setup-heading, dialog .setup-footer { padding: 15px 28px }
  dialog .setup-heading { display: flex; align-items: center; gap: 20px; border-bottom: 2px solid var(--ink) }
  dialog h1 { font-size: 1.75rem; margin-right: auto }
  .reset { font-size: .9rem }
  .reset svg { width: 18px }
  .dismiss { width: 44px; border-radius: 50% }
  .dismiss:enabled:hover, .reset:enabled:hover { background: var(--paper) }
  dialog .setup-body { overflow-y: auto; overscroll-behavior: contain; padding: 22px 28px 28px; scroll-padding-block: 16px }
  dialog .setup-footer { border-top: 2px solid var(--ink); background: var(--paper); padding-bottom: 20px }
  dialog .notice { border-radius: 10px; font-size: .9rem; margin: 0 0 12px }
  dialog .actions { margin: 0; flex-wrap: nowrap }
  dialog .actions button { padding: .6rem 1.2rem; min-width: 0; white-space: nowrap }
  dialog .actions .mint { min-width: 10rem }
  .cancel { margin-right: auto }
  .summary { font-size: .87rem; line-height: 1.3; font-weight: 700; text-align: right }
  @media (max-height: 700px) {
    dialog .panel { max-height: calc(100dvh - 32px) }
    dialog .setup-heading { padding-block: 7px }
    dialog .setup-footer { padding-block: 10px 15px }
  }
}
fieldset, .rules { display: grid; gap: 1.4rem; min-width: 0 }
fieldset { margin: 0; padding: 0; border: none; grid-template-columns: 1fr 1.3fr; gap: 1.4rem }
.rules { align-content: space-between }
h2 { font-size: 1.25rem; margin-bottom: .75rem; flex-wrap: wrap }
h2 small { font: 600 .82rem 'DM Sans Variable', sans-serif; letter-spacing: normal }
.row, .chips, .actions { display: flex; gap: .6rem }
.row button, .cards button { padding: .35rem .2rem; font-size: .9rem; border-radius: 12px }
.row button { flex: 1; text-transform: capitalize }
[aria-pressed=true] { background: var(--lilac) }
.levels button[aria-pressed=true] { background: #ffda46 }
.cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .6rem }
.cards button { position: relative; flex-direction: column; gap: .2rem; line-height: 1.12; font-size: .82rem; min-height: 72px }
.cards button[aria-pressed=true] { background: var(--mint) }
.tick { position: absolute; right: .2rem; top: .2rem; width: 16px; height: 16px }
.editions, .packs, .topics { grid-column: 1 / -1 }
.editions { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem 1.4rem }
.editions h2 { margin: 0 }
.editions .row { flex: 1 1 19rem; max-width: 34rem }
.editions button { min-width: 0; padding-inline: .4rem; gap: .35rem; white-space: nowrap }
.editions button:nth-child(3) { flex-grow: 1.45 }
.editions button svg { width: 18px; height: 18px }
.editions button[data-testid=edition-ng][aria-pressed=true], .packs button[aria-pressed=true] { background: var(--mint) }
.geography .rules { grid-column: 1 / -1; grid-template-columns: repeat(auto-fit, minmax(min(275px, 100%), 1fr)) }
.geography .levels button { flex-basis: auto; white-space: nowrap }
.geo-packs { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .6rem }
.geo-packs button { position: relative; flex-direction: column; justify-content: flex-start;
  gap: .45rem; text-align: center; padding: .75rem .45rem; font-size: .9rem; border-radius: 12px; line-height: 1.2 }
.geo-packs small { display: block; margin-top: .25rem; font-size: .78rem; font-weight: 600 }
.flag { width: 24px; height: 16px; border-radius: 3px; border: 1.5px solid var(--ink);
  background: linear-gradient(to right, #008751 33%, white 33% 67%, #008751 67%) }
label { display: block; position: relative }
label svg { position: absolute; top: 50%; left: .8rem; transform: translateY(-50%) }
input { padding: .55rem 1rem .55rem 2.8rem }
.chips, .actions { flex-wrap: wrap; align-items: center; margin-top: .8rem }
.chips button { min-height: 40px; padding: .35rem .75rem; font-size: .82rem }
.results { padding: .6rem; margin: .2rem -.6rem -.6rem }
.chips svg { width: 16px; height: 16px }
.actions { justify-content: flex-end; gap: 1rem }
button:disabled { opacity: .65 }
@media (max-width: 850px), (pointer: coarse) and (max-height: 500px) {
  .panel { display: contents; animation: none }
  h1 { font-size: clamp(19px, 5.9vw, 24px); margin-right: auto }
  .setup-heading .reset { width: auto; gap: 5px; font-size: 13px }
  .reset svg { width: 17px }
  .setup-footer { flex: none }
  .notice { margin: 0 0 10px; border-radius: 10px; font-size: .9rem }
  fieldset { grid-template-columns: minmax(0, 1fr); gap: 14px }
  .editions .row {
    max-width: none; background: var(--paper); border: 2px solid; border-radius: 15px;
    display: grid; grid-template-columns: 1fr 1fr 1.35fr 1.1fr; padding: 3px; gap: 2px;
  }
  .editions button {
    background: transparent; box-shadow: none; border: 2px solid transparent; border-radius: 10px;
    padding: 0; min-height: 42px; font-size: 13px; gap: 5px;
  }
  .editions button:enabled:hover, .editions button:enabled:active { box-shadow: none; transform: none }
  .editions button[aria-pressed=true] { border-color: var(--ink); background: var(--lilac) }
  .flag { width: 17px; height: 12px }
  .geo-packs { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 11px }
  .geo-packs button, .actions button, .rules .row button, .cards button {
    border-width: 2px; box-shadow: 2px 3px var(--ink);
  }
  .geo-packs button {
    min-width: 0; justify-content: center; gap: 4px; padding: 6px 3px;
    min-height: clamp(76px, 13svh, 108px); font-size: 14px; border-radius: 15px;
  }
  .geo-packs button[aria-pressed=true] { background: var(--lilac) }
  .geo-packs .pack-art { width: clamp(42px, 7.6svh, 59px) }
  .geo-packs .tick {
    width: 20px; height: 20px; top: 7px; right: 7px; padding: 3px; border-radius: 50%;
    background: var(--ink); color: var(--mint); stroke-width: 3;
  }
  .geo-packs button:first-child {
    grid-column: 1 / -1; flex-direction: row; justify-content: start; text-align: left;
    min-height: clamp(82px, 14.5svh, 116px); padding: 8px 22px 8px 12px; gap: 12px;
    font: 800 20px/1.04 var(--display); letter-spacing: -.035em;
  }
  .geo-packs button:first-child .pack-art { width: clamp(56px, 10svh, 74px) }
  .geo-packs small { font: 600 12px/1.3 'DM Sans Variable', sans-serif; letter-spacing: normal }
  .actions { margin: 0; gap: 10px }
  .actions button { width: 100%; min-width: 0; min-height: 52px; padding: .55rem; font: 800 18px var(--display) }
  .actions svg { width: 21px }
  .rules { gap: 18px }
  .rules h2 { margin-bottom: 8px; font: 800 15px 'DM Sans Variable', sans-serif; letter-spacing: normal }
  .rules .row { gap: 7px }
  .rules button { min-height: 44px; font-size: 13px; padding: 0 1px }
  .rules .levels button { flex-basis: auto }
  .rules button[aria-pressed=true] { background: #ffda46; box-shadow: inset 0 0 0 1px var(--ink) }
  .cards { margin-top: .8rem }
  .chips button { min-height: 44px }
}
.availability { display: flex; align-items: center; justify-content: space-between; gap: .6rem; margin-bottom: .55rem; font-size: .82rem; font-weight: 700 }
.clear-levels { display: block; min-height: 44px; text-decoration: underline; text-align: left }
.preview-global { display: inline-flex; text-decoration: underline; min-height: 44px; text-align: left }
.availability label { display: flex; align-items: center; min-height: 44px; gap: .4rem; white-space: nowrap; cursor: pointer }
.availability input { width: 18px; height: 18px; padding: 0; margin: 0; accent-color: var(--ink); appearance: auto }
@media(max-width: 420px) {
  .editions .flag { display: none }
  .cards { grid-template-columns: repeat(2, minmax(0, 1fr)) }
}
@media(max-width: 365px), (max-width: 850px) and (max-height: 715px) {
  fieldset { gap: 11px }
  .geo-packs button { font-size: 13px }
  .geo-packs button:first-child .pack-art { width: 55px }
  .editions button, .rules button { font-size: 12px }
}
</style>
