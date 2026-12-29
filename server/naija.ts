import music from '../content/ng/music.json' with { type: 'json' }
import screen from '../content/ng/screen.json' with { type: 'json' }
import culture from '../content/ng/culture.json' with { type: 'json' }
import knowledge from '../content/ng/knowledge.json' with { type: 'json' }
import { ngCategories, type QuizSettings } from '../shared/settings.ts'
import type { Card } from '../shared/protocol.ts'
import { modeFor, type Mode } from './mode.ts'

export const questions = [...music, ...screen, ...culture, ...knowledge]
type Entry = typeof questions[number]

// Partition once per isolate. Neither the client bundle nor the solo endpoint
// should contain a live card's answer key or its reference link.
const pools: Record<Mode, Entry[]> = { live: [], solo: [] }
for (const entry of questions) pools[modeFor(entry.prompt)].push(entry)

export function matches(entry: Entry, settings: QuizSettings) {
  const { categories, difficulties, pack } = settings
  if (difficulties.length && !difficulties.includes(entry.difficulty)) return false
  if (categories.length && !categories.includes(entry.category)) return false
  if (!pack || pack === 'general') return true
  return pack === 'music' ? entry.category === 'music' : pack === entry.pack
}

export function toCard(entry: Entry): Card {
  return {
    prompt: entry.prompt, options: [entry.answer, ...entry.wrong], correct: 0,
    category: ngCategories[entry.category], explanation: entry.explanation,
    source: 'naija', reference: entry.source,
  }
}

// Pick a category before a card so the larger catalogues don't drown out
// smaller ones. mixDeck handles answer shuffling and recent prompts.
export function naijaCards(mode: Mode, settings: QuizSettings): Card[] {
  const groups = new Map<string, Entry[]>()
  for (const entry of pools[mode]) {
    if (!matches(entry, settings)) continue
    const group = groups.get(entry.category)
    if (group) group.push(entry)
    else groups.set(entry.category, [entry])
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
