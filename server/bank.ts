import { DurableObject } from 'cloudflare:workers'
import type { Card } from '../shared/protocol.ts'
import { modeFor, type Mode } from './mode.ts'
import { catalogue } from './catalogue.ts'
import { cardKey, freshness, identify } from '../shared/sample.ts'
import { isFiltered, type QuizSettings } from '../shared/settings.ts'
import { fetchCards, providerUrl } from './provider.ts'

const endpoint = 'https://the-trivia-api.com/v2/questions?limit=50&types=text_choice'
export interface BankEnv {
  BANK: DurableObjectNamespace<QuestionBank>
  TRIVIA_URL?: string
}
interface Refresh { key: string; at: number }
interface Batch { cards: Card[]; expires: number; retryAt: number }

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
    return batch.cards.filter(card => modeFor(card.prompt) === mode)
  }
}

export async function getCards(env: BankEnv, mode: Mode, settings?: QuizSettings, recent: string[] = []): Promise<Card[]> {
  if (settings?.edition && settings.edition !== 'global') return catalogue(mode, settings, recent).cards.map(identify)
  if (env.TRIVIA_URL === 'off') return []
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // Separate queues keep slow filtered requests from delaying ordinary games.
    const filters = settings && isFiltered(settings) ? settings : undefined
    const cards = await Promise.race([
      env.BANK.getByName(filters ? 'filtered' : 'shared').cards(mode, filters),
      new Promise<Card[]>(resolve => { timer = setTimeout(() => resolve([]), 1600) }),
    ])
    const rank = freshness(recent)
    return cards.sort((a, b) => rank(cardKey(a)) - rank(cardKey(b))).slice(0, 25).map(identify)
  } catch {
    return []
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
