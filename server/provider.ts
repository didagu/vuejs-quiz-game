import type { Card } from '../shared/protocol.ts'
import type { QuizSettings } from '../shared/settings.ts'
import { promptKey } from '../shared/sample.ts'

function clean(value: unknown, limit: number) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f\u007f]/.test(value)) return ''
  return value.trim().replace(/\s+/g, ' ')
}

// The provider matches any selection within each group, and all active groups.
export function providerUrl(endpoint: string, settings?: QuizSettings) {
  const url = new URL(endpoint)
  for (const name of ['categories', 'difficulties', 'tags'] as const) {
    const values = settings?.[name]
    if (values?.length) url.searchParams.set(name, [...values].sort().join(','))
  }
  return url.toString()
}

export function parseCards(data: unknown, settings?: QuizSettings): Card[] {
  if (!Array.isArray(data)) return []
  const cards: Card[] = []
  const seen = new Set<string>()
  for (const row of data.slice(0, 50)) {
    if (row?.type !== 'text_choice' || !Array.isArray(row.incorrectAnswers) || row.incorrectAnswers.length !== 3) continue
    if (settings?.categories.length && !settings.categories.includes(row.category)) continue
    if (settings?.difficulties.length && !settings.difficulties.includes(row.difficulty)) continue
    if (settings?.tags.length && (!Array.isArray(row.tags) || !settings.tags.some(tag => row.tags.includes(tag)))) continue
    const prompt = clean(row.question?.text, 240)
    const key = promptKey(prompt)
    const category = clean(row.category, 48).replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())
    const options = [row.correctAnswer, ...row.incorrectAnswers].map(value => clean(value, 100))
    if (!key || seen.has(key) || !category || options.includes('') ||
        new Set(options.map(value => value.normalize('NFKC').toLowerCase())).size !== 4) continue
    seen.add(key)
    cards.push({
      prompt, category, options, correct: 0, source: 'trivia',
      explanation: clean(row.explanation, 400) || `The answer is ${options[0]}.`,
    })
  }
  return cards
}

export async function fetchCards(url: string, request: typeof fetch = fetch, timeoutMs = 1200, settings?: QuizSettings): Promise<Card[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await request(url, { signal: controller.signal, redirect: 'manual' })
    if (!response.ok || !response.body) return []
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0
    let body = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 256 * 1024) {
        controller.abort()
        return []
      }
      body += decoder.decode(value, { stream: true })
    }
    return parseCards(JSON.parse(body + decoder.decode()), settings)
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}
