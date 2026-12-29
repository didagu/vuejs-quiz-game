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
    return { ...card, options, correct: options.indexOf(card.options[card.correct]) }
  })
}

export function promptKey(prompt: string) {
  return prompt.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

// Flag rounds share the same text. Their picture identifies the question.
export function cardKey(card: Card) {
  return card.flag ? 'flag:' + card.flag : promptKey(card.prompt)
}

// Deal unseen provider cards first, then local ones. Reuse oldest prompts only
// when both pools are exhausted, keeping rematches fresh during an outage.
export function mixDeck(remote: Card[], local: Card[], count: number, recent: string[]): Card[] {
  const available = new Map<string, Card>()
  for (const card of [...shuffle(remote), ...shuffle(local)]) {
    const key = cardKey(card)
    if (!available.has(key)) available.set(key, card)
  }
  const candidates = [...available.keys()].sort((a, b) => recent.indexOf(a) - recent.indexOf(b))
  const chosen = candidates.slice(0, count)
  const history = [...recent.filter(key => !chosen.includes(key)), ...chosen]
  recent.splice(0, recent.length, ...history.slice(-50))
  return sample(chosen.map(key => available.get(key)!), count)
}
