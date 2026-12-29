import { promptKey } from '../shared/sample.ts'

export type Mode = 'solo' | 'live'

// A prompt always belongs to the same mode, even across refreshes. A caller
// cycling through /api/solo cannot retrieve the live pool's answer keys.
export function modeFor(prompt: string): Mode {
  let hash = 0
  for (const char of promptKey(prompt)) hash = Math.imul(hash, 31) + char.charCodeAt(0)
  return hash & 1 ? 'live' : 'solo'
}
