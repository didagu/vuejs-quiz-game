import { DurableObject } from 'cloudflare:workers'
import type { Card } from '../shared/protocol.ts'
import { promptKey } from '../shared/sample.ts'
import { fetchCards } from './provider.ts'

const endpoint = 'https://the-trivia-api.com/v2/questions?limit=50&types=text_choice'
type Mode = 'solo' | 'live'
export interface BankEnv {
  BANK: DurableObjectNamespace<QuestionBank>
  TRIVIA_URL?: string
}
interface Batch { cards: Card[]; expires: number; retryAt: number }

// A prompt always belongs to the same mode, even across refreshes. A caller
// cycling through /api/solo cannot retrieve the live pool's answer keys.
function modeFor(prompt: string): Mode {
  let hash = 0
  for (const char of promptKey(prompt)) hash = Math.imul(hash, 31) + char.charCodeAt(0)
  return hash & 1 ? 'live' : 'solo'
}

export class QuestionBank extends DurableObject<BankEnv> {
  async cards(mode: Mode): Promise<Card[]> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const storage = this.ctx.storage.kv
      let batch = storage.get<Batch>('batch')
      if (!batch || Date.now() >= batch.retryAt) {
        const cards = await fetchCards(this.env.TRIVIA_URL || endpoint)
        const now = Date.now()
        batch = {
          cards: cards.length ? cards : batch?.cards ?? [],
          expires: cards.length ? now + 86_400_000 : batch?.expires ?? 0,
          retryAt: now + 60_000,
        }
        storage.put('batch', batch)
      }
      return Date.now() < batch.expires ? batch.cards.filter(card => modeFor(card.prompt) === mode).slice(0, 25) : []
    })
  }
}

export async function getCards(env: BankEnv, mode: Mode): Promise<Card[]> {
  if (env.TRIVIA_URL === 'off') return []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      env.BANK.getByName('shared').cards(mode),
      new Promise<Card[]>(resolve => { timer = setTimeout(() => resolve([]), 1600) }),
    ])
  } catch {
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
