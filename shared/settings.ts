// English names and slugs from https://the-trivia-api.com/v2/tag-registry
// (CC BY-NC 4.0). Category tags are presented separately below.
import registry from './topics.json' with { type: 'json' }

export const topics: Record<string, string> = registry
export const categories: Record<string, string> = {
  science: 'Science', geography: 'Geography', history: 'History', music: 'Music',
  film_and_tv: 'Film & TV', sport_and_leisure: 'Sport & Leisure',
  food_and_drink: 'Food & Drink', arts_and_literature: 'Arts & Literature',
  general_knowledge: 'General Knowledge', society_and_culture: 'Society & Culture',
}

export const ngCategories: Record<string, string> = {
  music: 'Naija Music', screen: 'Nollywood & TV', sport: 'Sport', pidgin: 'Pidgin & Slang',
  food: 'Food', life: 'Everyday Life', books: 'Books', campus: 'Campus Life',
  places: 'Places', history: 'History & Heritage', civic: 'Public Life',
}

export const ngPacks: Record<string, string> = {
  general: 'How Nigerian Are You?', street: 'Area Boy or Ajebutter?', nineties: 'Born in the 90s',
  music: 'Sabi Your Music?', diaspora: 'Japa Chronicles',
}

export interface QuizSettings {
  edition?: 'global' | 'ng'
  pack?: string
  count: number
  seconds: number
  categories: string[]
  difficulties: string[]
  tags: string[]
}

export function defaultSettings(live: boolean): QuizSettings {
  return { count: live ? 5 : 10, seconds: live ? 15 : 0, categories: [], difficulties: [], tags: [] }
}

export function isFiltered(s: QuizSettings) {
  return s.edition === 'ng' || !!(s.categories.length || s.difficulties.length || s.tags.length)
}

function selection(value: unknown, max: number, allowed: (key: string) => boolean): value is string[] {
  return Array.isArray(value) && value.length <= max && new Set(value).size === value.length &&
    value.every(key => typeof key === 'string' && allowed(key))
}

export function parseSettings(value: unknown, live: boolean): QuizSettings | undefined {
  if (!value || typeof value !== 'object') return
  const s = value as Partial<QuizSettings>
  const ng = s.edition === 'ng'
  if (s.edition !== undefined && !ng && s.edition !== 'global') return
  if (s.pack !== undefined && (!ng || typeof s.pack !== 'string' || !Object.hasOwn(ngPacks, s.pack))) return
  const allowedCategories = ng ? ngCategories : categories
  if (typeof s.count !== 'number' || ![5, 10, 15, 20].includes(s.count) ||
      typeof s.seconds !== 'number' || ![10, 15, 30, 60].includes(s.seconds) && (live || s.seconds !== 0) ||
      !selection(s.categories, s.pack ? 0 : Object.keys(allowedCategories).length, key => Object.hasOwn(allowedCategories, key)) ||
      !selection(s.difficulties, 3, key => ['easy', 'medium', 'hard'].includes(key)) ||
      !selection(s.tags, ng ? 0 : 3, key => Object.hasOwn(topics, key))) return
  return {
    ...(ng ? { edition: s.edition, pack: s.pack } : {}),
    count: s.count, seconds: s.seconds, categories: [...s.categories].sort(),
    difficulties: [...s.difficulties].sort(), tags: [...s.tags].sort(),
  }
}

export function describeSettings(s: QuizSettings) {
  const ng = s.edition === 'ng'
  const labels = ng ? ngCategories : categories
  return [
    ng ? 'Naija' : 'Global',
    `${s.count} questions`, s.seconds ? `${s.seconds}s each` : 'No timer',
    s.difficulties.length ? s.difficulties.map(d => d[0].toUpperCase() + d.slice(1)).join(', ') : 'Mixed difficulty',
    s.pack ? ngPacks[s.pack] : s.categories.length ? s.categories.map(c => labels[c]).join(', ') : 'All categories',
    s.tags.map(t => topics[t]).join(', '),
  ].filter(Boolean).join(' · ')
}
