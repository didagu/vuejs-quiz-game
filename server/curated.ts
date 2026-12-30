import type { Card } from '../shared/protocol.ts'
import { curatedPacks, type QuizSettings } from '../shared/settings.ts'
import type { Mode } from './mode.ts'
import { family } from './originals/family.ts'
import { street, parents } from './originals/voices.ts'
import { school, owambe, service } from './originals/events.ts'
import { food } from './originals/kitchen.ts'
import { japa, city } from './originals/places.ts'
import { retro, proverbs } from './originals/memories.ts'

const packs: Record<string, string> = { family, street, parents, school, owambe, food, japa, retro, proverbs, service, city }
const references: Record<string, string> = {
  service: 'https://www.nysc.gov.ng/serviceyear.html',
}

// Append questions in solo/live pairs. Stable slugs survive edits to wording.
// An optional eighth field bumps the revision after a correction.
export function curatedCards(mode: Mode, settings: QuizSettings): Card[] {
  const pack = settings.pack
  if (!pack || !Object.hasOwn(packs, pack)) return []
  return packs[pack].trim().split('\n')
    .filter((_, index) => index % 2 === (mode === 'solo' ? 0 : 1))
    .map(row => {
      const [slug, prompt, answer, b, c, d, explanation, revision = '1'] = row.split('|')
      return {
        source: 'curated', category: curatedPacks[pack], questionId: 'original-' + pack + '-' + slug,
        revision: Number(revision), prompt, options: [answer, b, c, d], correct: 0,
        explanation, reference: references[pack],
      }
    })
}
