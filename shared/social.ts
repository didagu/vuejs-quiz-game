import type { Card } from './protocol.ts'

export type ShareCard = Card & { proof?: string; questionId?: string; revision?: number }
// Keep score as the correct count for legacy challenge links and clients.
export interface Challenge { cards: ShareCard[]; score: number; points?: number; seconds: number; expires: number }
export interface Daily { day: string; cards: Card[] }

export function lagosDay(now = Date.now()) {
  // WAT is UTC+1 all year.
  return new Date(now + 3600000).toISOString().slice(0, 10)
}

// Only the public card fields travel with a challenge. Normalize option order
// so a shuffled replay validates against the same original card.
export function publicCard(card: ShareCard): ShareCard {
  const { prompt, category, options, correct, explanation, reference, source, flag, questionId, revision } = card
  const sorted = [...options].sort()
  return { prompt, category, options: sorted, correct: sorted.indexOf(options[correct]),
    explanation, reference, source, flag, questionId, revision }
}
