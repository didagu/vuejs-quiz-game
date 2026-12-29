import type { Card } from './protocol.ts'

export interface QuizEvent {
  event: 'quiz_start_requested' | 'quiz_start_resolved' | 'quiz_finished'
  attemptId: string
  mode: 'quick' | 'custom' | 'live'
  outcome?: 'started' | 'shorter_offered' | 'no_matches' | 'error'
  durationMs?: number
  rounds?: number
  deckSource?: 'provider' | 'local' | 'mixed'
}

export function quizDeckSource(cards: readonly Card[]): NonNullable<QuizEvent['deckSource']> {
  const provider = cards.filter(card => card.source === 'trivia').length
  return !provider ? 'local' : provider === cards.length ? 'provider' : 'mixed'
}
