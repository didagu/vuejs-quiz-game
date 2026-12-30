import type { Card } from './protocol.ts'

export function shuffle<T>(values: readonly T[]): T[] {
  const shuffled = [...values]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    const value = shuffled[index]
    shuffled[index] = shuffled[swap]
    shuffled[swap] = value
  }
  return shuffled
}

export function sample(questions: readonly Card[], count: number): Card[] {
  return shuffle(questions).slice(0, Math.max(0, count)).map(card => {
    const options = shuffle(card.options)
    return { ...identify(card), options, correct: options.indexOf(card.options[card.correct]) }
  })
}

export function promptKey(prompt: string) {
  return prompt.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

// Compact, deterministic identifiers for catalogues without an authored ID.
// Ignore punctuation and answer order. Flags share a prompt, so use the image.
export function promptId(prompt: string) {
  let hash = 2166136261
  for (const char of promptKey(prompt)) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  return 'q-' + (hash >>> 0).toString(36)
}

export function cardKey(card: Card) {
  return card.questionId ?? (card.flag ? 'flag:' + card.flag : promptId(card.prompt))
}

export function identify(card: Card) {
  return { ...card, questionId: cardKey(card), revision: card.revision ?? 1 }
}

export const historyLimit = 4096

export function freshness(recent: string[]) {
  const order = new Map(recent.map((id, i) => [id, i]))
  return (id: string) => order.get(id) ?? -1
}

export function prioritize(cards: Card[], recent: string[]) {
  const rank = freshness(recent)
  return shuffle(cards).sort((a, b) => rank(cardKey(a)) - rank(cardKey(b)))
}

// Deal unseen provider cards first, then local ones. Reuse oldest prompts only
// when both pools are exhausted, keeping rematches fresh during an outage.
export function mixDeck(remote: Card[], local: Card[], count: number, recent: string[], freshOnly = false): Card[] {
  const available = new Map<string, Card>()
  for (const card of [...shuffle(remote), ...shuffle(local)]) {
    const key = cardKey(card)
    if (!available.has(key)) available.set(key, card)
  }
  const rank = freshness(recent)
  const candidates = [...available.keys()].sort((a, b) => rank(a) - rank(b))
  const chosen = candidates.filter(key => !freshOnly || rank(key) < 0).slice(0, count)
  const history = [...recent.filter(key => !chosen.includes(key)), ...chosen]
  recent.splice(0, recent.length, ...history.slice(-historyLimit))
  return sample(chosen.map(key => available.get(key)!), count)
}
