import { pools, toCard } from './naija.ts'
import { lagosDay } from '../shared/social.ts'
import { cardKey } from '../shared/sample.ts'

// Rotate through categories, then draw within each one. The day drives a
// repeatable permutation across isolates. No live catalogue rows are eligible.
export function dailyQuiz(now = Date.now()) {
  const day = lagosDay(now)
  let seed = Date.parse(day) / 86400000
  function draw<T>(items: T[]): T {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return items.splice(Math.floor(seed / 4294967296 * items.length), 1)[0]
  }
  const buckets = new Map<string, typeof pools.solo[number][]>()
  for (const row of pools.solo) {
    if (!buckets.has(row[8])) buckets.set(row[8], [])
    buckets.get(row[8])!.push(row)
  }
  const cards = []
  const seen = new Set<string>()
  while (cards.length < 10 && buckets.size) {
    const categories = [...buckets.keys()]
    while (categories.length && cards.length < 10) {
      const category = draw(categories)
      const bucket = buckets.get(category)!
      const card = toCard(draw(bucket))
      if (!bucket.length) buckets.delete(category)
      if (seen.has(cardKey(card))) continue
      seen.add(cardKey(card))
      cards.push(card)
    }
  }
  return { day, cards }
}
