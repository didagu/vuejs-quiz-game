import { freshness, promptId } from '../shared/sample.ts'
import catalogue from '../generated/ng.json' with { type: 'json' }
import { ngCategories, type QuizSettings } from '../shared/settings.ts'
import type { Card } from '../shared/protocol.ts'
import { modeFor, type Mode } from './mode.ts'
import community from '../content/community.json' with { type: 'json' }

// The compiler partitions the Worker-only catalogue. Keep rows packed until
// selection so starting an isolate doesn't require visiting every question.
type Row = readonly [
  prompt: string, answer: string, wrong1: string, wrong2: string, wrong3: string,
  explanation: string, sourceIndex: number, difficulty: string, category: string, pack: string, revision?: number,
]
if (catalogue.version !== 1) throw new Error('Unsupported Naija catalogue version')
export const pools = catalogue as unknown as Record<Mode, readonly Row[]>
// The moderator export is reviewed in Git. Gameplay has no database dependency.
type Contribution = { prompt:string; answer:string; wrong:string[]; explanation:string; reference:string; difficulty:string; category:string; revision:number }
const approved = community as Contribution[]
const sources = [...catalogue.sources, ...approved.map(item => item.reference)]
const playable = { solo: [...pools.solo], live: [...pools.live] }
approved.forEach((item,index) => {
  const {prompt,answer,wrong,explanation,difficulty,category} = item
  playable[modeFor(prompt)].push([prompt,answer,wrong[0],wrong[1],wrong[2],explanation,
    catalogue.sources.length + index,difficulty,category,'general', item.revision])
})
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
    source: 'naija', reference: sources[sourceIndex], revision: entry[10] ?? 1,
  }
}

const ids = new Map([...playable.solo, ...playable.live].map(row => [row, promptId(row[0])]))
const id = (row: Row) => ids.get(row)!

export function naijaPool(mode: Mode, settings: QuizSettings, recent: string[]) {
  const rank = freshness(recent)
  const groups = new Map<string, Row[]>()
  const used: Row[] = []
  let fresh = 0
  for (const entry of playable[mode]) {
    if (!matches(entry, settings)) continue
    if (rank(id(entry)) >= 0) {
      used.push(entry)
      continue
    }
    fresh++
    const group = groups.get(category(entry))
    if (group) group.push(entry)
    else groups.set(category(entry), [entry])
  }

  // Pick a category before a card so larger catalogues don't drown out smaller ones.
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
  if (result.length < 25) {
    used.sort((a, b) => rank(id(a)) - rank(id(b)))
    result.push(...used.slice(0, 25 - result.length).map(toCard))
  }
  return { cards: result, fresh, total: fresh + used.length }
}

export function naijaCards(mode: Mode, settings: QuizSettings, recent: string[] = []) {
  return naijaPool(mode, settings, recent).cards
}
