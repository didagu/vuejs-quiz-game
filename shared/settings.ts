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

export interface QuizSettings {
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
  return !!(s.categories.length || s.difficulties.length || s.tags.length)
}

function selection(value: unknown, max: number, allowed: (key: string) => boolean): value is string[] {
  return Array.isArray(value) && value.length <= max && new Set(value).size === value.length &&
    value.every(key => typeof key === 'string' && allowed(key))
}

export function parseSettings(value: unknown, live: boolean): QuizSettings | undefined {
  if (!value || typeof value !== 'object') return
  const s = value as Partial<QuizSettings>
  if (typeof s.count !== 'number' || ![5, 10, 15, 20].includes(s.count) ||
      typeof s.seconds !== 'number' || ![10, 15, 30, 60].includes(s.seconds) && (live || s.seconds !== 0) ||
      !selection(s.categories, 10, key => Object.hasOwn(categories, key)) ||
      !selection(s.difficulties, 3, key => ['easy', 'medium', 'hard'].includes(key)) ||
      !selection(s.tags, 3, key => Object.hasOwn(topics, key))) return
  return {
    count: s.count, seconds: s.seconds, categories: [...s.categories].sort(),
    difficulties: [...s.difficulties].sort(), tags: [...s.tags].sort(),
  }
}

export function describeSettings(s: QuizSettings) {
  return [
    `${s.count} questions`, s.seconds ? `${s.seconds}s each` : 'No timer',
    s.difficulties.length ? s.difficulties.map(d => d[0].toUpperCase() + d.slice(1)).join(', ') : 'Mixed difficulty',
    s.categories.length ? s.categories.map(c => categories[c]).join(', ') : 'All categories',
    s.tags.map(t => topics[t]).join(', '),
  ].filter(Boolean).join(' · ')
}
