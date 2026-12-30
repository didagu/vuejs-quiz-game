import { curatedCards } from './curated.ts'
import { geographyPool } from './geography.ts'
import { naijaPool } from './naija.ts'
import { cardKey, prioritize } from '../shared/sample.ts'
import type { Mode } from './mode.ts'
import type { QuizSettings } from '../shared/settings.ts'

export function catalogue(mode: Mode, settings: QuizSettings, recent: string[]) {
  if (settings.edition === 'ng') return naijaPool(mode, settings, recent)
  const geo = settings.edition === 'geo'
  const pool = geo ? geographyPool(mode, settings, recent) : curatedCards(mode, settings)
  const seen = new Set(recent)
  const fresh = pool.filter(card => !seen.has(cardKey(card))).length
  const mix = geo && (!settings.pack || settings.pack === 'world')
  const cards = mix ? pool.slice(0, settings.count) : prioritize(pool, recent).slice(0, 25)
  return { cards, fresh, total: pool.length }
}
