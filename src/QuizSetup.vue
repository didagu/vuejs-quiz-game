<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import {
  ArrowLeft, ArrowRight, BookOpen, Brain, Check, Clapperboard, FlaskConical, Globe,
  GraduationCap, Landmark, MapPin, MessageCircle, Music, RotateCcw, Search, Shuffle, Trophy, Users, Utensils, X,
} from '@lucide/vue'
import { categories, defaultSettings, ngCategories, ngPacks, topics, type QuizSettings } from '../shared/settings.ts'

const props = defineProps<{
  initial: QuizSettings
  live: boolean
  busy: boolean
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
const naija = computed(() => draft.value.edition === 'ng')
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

function selectEdition(edition: 'global' | 'ng') {
  if (edition === (draft.value.edition ?? 'global')) return
  search.value = ''
  change({ edition, categories: [], tags: [], pack: undefined })
}

function reset() {
  search.value = ''
  draft.value = defaultSettings(props.live)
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
  <main class="setup" data-testid="quiz-setup">
    <div class="strip">
      <button class="bare" data-testid="setup-cancel" :disabled="live && busy" @click="emit('cancel')"><ArrowLeft/> Back</button>
      <button class="small" data-testid="setup-reset" :disabled="busy"
        @click="reset"><RotateCcw/> Reset</button>
    </div>
    <div class="panel">
      <h1 tabindex="-1">{{ live ? 'Room settings' : 'Set up your solo quiz' }}</h1>
      <fieldset :disabled="busy">
        <section class="editions">
          <h2>Edition</h2>
          <div class="row">
            <button data-testid="edition-global" :aria-pressed="!naija" @click="selectEdition('global')">
              <Globe/> Global
            </button>
            <button data-testid="edition-ng" :aria-pressed="naija" @click="selectEdition('ng')">
              <span class="flag" aria-hidden="true"></span> Naija
            </button>
          </div>
        </section>
        <section v-if="naija" class="packs">
          <h2>Quick packs <small>Pick a pack or choose your own categories below</small></h2>
          <div class="chips">
            <button v-for="(name, key) in ngPacks" :key="key" class="small" :data-testid="'pack-' + key"
              :aria-pressed="draft.pack === key" @click="change({ pack: key, categories: [] })">{{ name }}</button>
          </div>
        </section>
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
          <section>
            <h2>Difficulty</h2>
            <div class="row levels">
              <button data-testid="difficulty-mixed" :aria-pressed="!draft.difficulties.length"
                @click="change({ difficulties: [] })">Mixed</button>
              <button v-for="level in ['easy', 'medium', 'hard']" :key="level" :data-testid="'difficulty-' + level"
                :aria-pressed="draft.difficulties.includes(level)" @click="toggle('difficulties', level)">{{ level }}</button>
            </div>
          </section>
        </div>
        <section>
          <h2>Categories <small>Pick one or more</small></h2>
          <div class="cards">
            <button data-testid="category-any" :aria-pressed="!draft.categories.length && !draft.pack"
              @click="change({ categories: [], pack: undefined })"><Shuffle/> Any category</button>
            <button v-for="(name, key) in (naija ? ngCategories : categories)" :key="key" :data-testid="'category-' + key"
              :aria-pressed="draft.categories.includes(key)" @click="toggle('categories', key)">
              <component :is="icons[key] || Brain"/>{{ name }}
              <Check v-if="draft.categories.includes(key)" class="tick"/>
            </button>
          </div>
        </section>
        <section v-if="!naija" class="topics">
          <h2>Topics <small>Optional · {{ draft.tags.length }} of 3</small></h2>
          <label v-if="draft.tags.length < 3">
            <Search/>
            <input ref="topicSearch" v-model="search" type="search" aria-label="Search topics" data-testid="topic-search"
              placeholder="Search topics" @keydown.esc="search = ''">
          </label>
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
          <small class="credit">Topics from <a href="https://the-trivia-api.com/" target="_blank" rel="noopener">The Trivia API</a>
            · <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a></small>
        </section>
      </fieldset>
      <p v-if="notice" class="notice" data-testid="setup-notice" role="alert">{{ notice }}</p>
      <div class="actions">
        <button v-if="!live && available" class="lilac" data-testid="setup-accept" :disabled="busy"
          @click="emit('accept')">Play {{ available }} {{ available === 1 ? 'question' : 'questions' }}</button>
        <button class="mint" data-testid="setup-submit" :disabled="busy" @click="emit('submit', { ...draft })">
          {{ busy ? (live ? 'Saving…' : 'Loading questions…') : live ? 'Apply settings' : 'Play quiz' }} <ArrowRight/>
        </button>
      </div>
    </div>
  </main>
</template>

<style scoped>
.setup { width: min(1000px, 90%); margin: 0 auto 4rem }
.strip { margin-bottom: 1rem }
fieldset, .rules { display: grid; gap: 1.4rem; min-width: 0 }
fieldset { margin: 1.5rem 0; padding: 0; border: none; grid-template-columns: 1fr 1.3fr; gap: 1.7rem }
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
.editions .row { flex: 1; max-width: 22rem }
.editions button { min-width: 6rem }
.editions button:last-child[aria-pressed=true], .packs button[aria-pressed=true] { background: var(--mint) }
.flag { width: 24px; height: 16px; border-radius: 3px; border: 1.5px solid var(--ink);
  background: linear-gradient(to right, #008751 33%, white 33% 67%, #008751 67%) }
label { display: block; position: relative }
label svg { position: absolute; top: 50%; left: .8rem; transform: translateY(-50%) }
input { padding: .55rem 1rem .55rem 2.8rem }
.chips, .actions { flex-wrap: wrap; align-items: center; margin-top: .8rem }
.chips button { min-height: 40px; padding: .35rem .75rem; font-size: .82rem }
.results { max-height: 12rem; overflow-y: auto; padding: .6rem; margin: .2rem -.6rem -.6rem }
.chips svg { width: 16px; height: 16px }
.actions { justify-content: flex-end; gap: 1rem }
.actions button { min-width: 12rem }
button:disabled { opacity: .65 }
@media(max-width: 850px) {
  .setup { max-width: 600px }
  fieldset { grid-template-columns: minmax(0, 1fr) }
  .actions button { width: 100% }
}
@media(max-width: 480px) {
  .cards, .levels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)) }
  .row button { font-size: .82rem }
}
</style>
