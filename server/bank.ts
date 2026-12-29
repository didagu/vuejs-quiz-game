import { DurableObject } from 'cloudflare:workers'
import type { Card } from '../shared/protocol.ts'
import { promptKey } from '../shared/sample.ts'
import { isFiltered, type QuizSettings } from '../shared/settings.ts'
import { fetchCards, providerUrl } from './provider.ts'

const endpoint = 'https://the-trivia-api.com/v2/questions?limit=50&types=text_choice'
type Mode = 'solo' | 'live'
export interface BankEnv {
  BANK: DurableObjectNamespace<QuestionBank>
  TRIVIA_URL?: string
}
interface Refresh { key: string; at: number }
interface Batch { cards: Card[]; expires: number; retryAt: number }

// A prompt always belongs to the same mode, even across refreshes. A caller
// cycling through /api/solo cannot retrieve the live pool's answer keys.
function modeFor(prompt: string): Mode {
  let hash = 0
  for (const char of promptKey(prompt)) hash = Math.imul(hash, 31) + char.charCodeAt(0)
  return hash & 1 ? 'live' : 'solo'
}

export class QuestionBank extends DurableObject<BankEnv> {
  private readonly refreshing = new Map<string, Promise<Batch>>()

  async cards(mode: Mode, settings?: QuizSettings): Promise<Card[]> {
    const storage = this.ctx.storage.kv
    const url = providerUrl(this.env.TRIVIA_URL || endpoint, settings)
    const key = settings ? url : 'batch'
    const pending = this.refreshing.get(key)
    if (pending) return this.available(await pending, mode)

    const batch = storage.get<Batch>(key)
    const start = Date.now()
    if (batch && start < batch.retryAt) return this.available(batch, mode)
    if (settings) {
      const recent = storage.get<Refresh[]>('recent') ?? []
      const active = recent.filter(item => start - item.at < 60_000)
      if (active.length >= 6 || active.some(item => item.key === key)) {
        return this.available(batch, mode)
      }
      // Reserve a slot before provider I/O so concurrent misses share the quota.
      const next = [{ key, at: start }, ...recent.filter(item => item.key !== key)]
      if (next.length > 16) storage.delete(next.pop()!.key)
      storage.put('recent', next)
    }

    const refresh = this.refresh(key, url, batch, settings)
    this.refreshing.set(key, refresh)
    try {
      return this.available(await refresh, mode)
    } finally {
      this.refreshing.delete(key)
    }
  }

  private async refresh(key: string, url: string, previous: Batch | undefined, settings?: QuizSettings) {
    const cards = await fetchCards(url, fetch, 1200, settings)
    const now = Date.now()
    const batch: Batch = {
      cards: cards.length ? cards : previous?.cards ?? [],
      expires: cards.length ? now + 86_400_000 : previous?.expires ?? 0,
      retryAt: now + 60_000,
    }
    this.ctx.storage.kv.put(key, batch)
    return batch
  }

  private available(batch: Batch | undefined, mode: Mode) {
    if (!batch || Date.now() >= batch.expires) return []
    return batch.cards.filter(card => modeFor(card.prompt) === mode).slice(0, 25)
  }
}

export async function getCards(env: BankEnv, mode: Mode, settings?: QuizSettings): Promise<Card[]> {
  if (env.TRIVIA_URL === 'off') return []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // Separate queues keep slow filtered requests from delaying ordinary games.
    const filters = settings && isFiltered(settings) ? settings : undefined
    return await Promise.race([
      env.BANK.getByName(filters ? 'filtered' : 'shared').cards(mode, filters),
      new Promise<Card[]>(resolve => { timer = setTimeout(() => resolve([]), 1600) }),
    ])
  } catch {
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
