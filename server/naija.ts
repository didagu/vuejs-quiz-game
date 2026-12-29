import catalogue from '../generated/ng.json' with { type: 'json' }
import { ngCategories, type QuizSettings } from '../shared/settings.ts'
import type { Card } from '../shared/protocol.ts'
import type { Mode } from './mode.ts'

// The compiler partitions the Worker-only catalogue. Keep rows packed until
// selection so starting an isolate doesn't require visiting every question.
type Row = readonly [
  prompt: string, answer: string, wrong1: string, wrong2: string, wrong3: string,
  explanation: string, sourceIndex: number, difficulty: string, category: string, pack: string,
]
if (catalogue.version !== 1) throw new Error('Unsupported Naija catalogue version')
export const pools = catalogue as unknown as Record<Mode, readonly Row[]>
const difficulty = (row: Row) => row[7]
const category = (row: Row) => row[8]
const packId = (row: Row) => row[9]

export function matches(entry: Row, settings: QuizSettings) {
  const { categories, difficulties, pack } = settings
  if (difficulties.length && !difficulties.includes(difficulty(entry))) return false
  if (categories.length && !categories.includes(category(entry))) return false
  if (!pack || pack === 'general') return true
  return pack === 'music' ? category(entry) === 'music' : pack === packId(entry)
}

export function toCard(entry: Row): Card {
  const [prompt, answer, wrong1, wrong2, wrong3, explanation, sourceIndex] = entry
  return {
    prompt, options: [answer, wrong1, wrong2, wrong3], correct: 0,
    category: ngCategories[category(entry)], explanation,
    source: 'naija', reference: catalogue.sources[sourceIndex],
  }
}

// Pick a category before a card so the larger catalogues don't drown out
// smaller ones. mixDeck handles answer shuffling and recent prompts.
export function naijaCards(mode: Mode, settings: QuizSettings): Card[] {
  const groups = new Map<string, Row[]>()
  for (const entry of pools[mode]) {
    if (!matches(entry, settings)) continue
    const group = groups.get(category(entry))
    if (group) group.push(entry)
    else groups.set(category(entry), [entry])
  }
  const available = [...groups.values()]
  const result: Card[] = []
  while (available.length && result.length < 25) {
    const index = Math.floor(Math.random() * available.length)
    const group = available[index]
    const position = Math.floor(Math.random() * group.length)
    result.push(toCard(group[position]))
    group[position] = group[group.length - 1]
    group.pop()
    if (!group.length) available.splice(index, 1)
  }
  return result
}
