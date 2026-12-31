import { promptKey } from '../shared/sample.ts'

export type Mode = 'solo' | 'live'

// Partition trivia prompts consistently across refreshes. Geography uses
// this only to choose the direction of each Nigerian state question.
export function modeFor(prompt: string): Mode {
  let hash = 0
  for (const char of promptKey(prompt)) hash = Math.imul(hash, 31) + char.charCodeAt(0)
  return hash & 1 ? 'live' : 'solo'
}
