import type { Card } from '../shared/protocol.ts'
import { cardKey, sample } from '../shared/sample.ts'

export interface Result extends Card {
  points?: number
  answer: string
  choice: number | null
  status: 'correct' | 'wrong' | 'missed' | 'waiting'
}

export type Run = { kind: 'daily'; day: string; practice?: boolean } | { kind: 'challenge'; target: number; points?: number } | { kind: 'retry' }
interface Tally { right: number; total: number }
export interface Progress {
  games: number
  answers: Tally
  best: number
  categories: Record<string, Tally>
  questions: Record<string, Tally>
  daily?: { day: string; grid: string; score: number; points?: number; streak: number; best: number }
  last?: { review: Result[]; id: string }
  live?: { review: Result[]; id: string }
}

export function emptyProgress(): Progress {
  return { games: 0, best: 0, answers: { right: 0, total: 0 }, questions: {}, categories: {} }
}

export function totalPoints(review: Result[]) {
  return review.reduce((sum, item) => sum + (item.status === 'correct' ? item.points ?? 100 : 0), 0)
}

export function challengeOutcome(run: Extract<Run, { kind: 'challenge' }>, review: Result[]) {
  // Before speed scoring, challenge links only stored the number correct.
  const earned = run.points === undefined ? review.filter(item => item.status === 'correct').length : totalPoints(review)
  const target = run.points ?? run.target
  return earned === target ? 'It’s a tie!' : earned > target ? 'You won!' : 'Your friend won!'
}

export function accuracy(tally: Tally) {
  return Math.round(tally.right * 100 / (tally.total || 1))
}

export function dayGap(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86400000
}

export function isMiss(item: Result) {
  return item.status === 'wrong' || item.status === 'missed'
}

export function retryCards(review: Result[]) {
  const missed = review.filter(isMiss)
  return sample(missed, missed.length)
}

function add(tally: Tally, correct: boolean) {
  tally.total++
  if (correct) tally.right++
}

function increment(group: Record<string, Tally>, key: string, correct: boolean) {
  // Prefix external labels to avoid special object property names.
  const tally = group['/' + key] ??= { right: 0, total: 0 }
  add(tally, correct)
}

export function record(progress: Progress, review: Result[], id: string, live: boolean, run?: Run) {
  if (!review.length || !review.some(item => item.status !== 'waiting') ||
    id === progress.last?.id || id === progress.live?.id) return false
  progress.last = { review, id }
  if (live) progress.live = progress.last
  progress.games++
  let streak = 0
  let score = 0
  for (const item of review) {
    if (item.status === 'waiting') {
      streak = 0
      continue
    }
    const right = item.status === 'correct'
    if (right) score++
    streak = right ? streak + 1 : 0
    progress.best = Math.max(progress.best, streak)
    add(progress.answers, right)
    increment(progress.categories, item.category, right)
    increment(progress.questions, cardKey(item), right)
  }
  const keys = Object.keys(progress.questions)
  for (const key of keys.slice(0, Math.max(0, keys.length - 2000))) delete progress.questions[key]
  if (run?.kind === 'daily') {
    const last = progress.daily
    if (last && run.day <= last.day) return true
    const days = last && dayGap(last.day, run.day) === 1 ? last.streak + 1 : 1
    const squares = review.map(item => item.status === 'correct' ? '🟩' : '⬜')
    const grid = [squares.slice(0, 5), squares.slice(5)].filter(row => row.length).map(row => row.join('')).join('\n')
    progress.daily = { day: run.day, score, points: totalPoints(review), grid, streak: days, best: Math.max(days, last?.best ?? 0) }
  }
  return true
}

export const progressKey = 'quizbolt-progress-v1'
export function parseProgress(value: string | null): Progress {
  try {
    const saved = JSON.parse(value ?? 'null')
    if (saved && Number.isInteger(saved.games) && saved.answers && saved.categories && saved.questions &&
      [saved.last, saved.live].every(entry => !entry || Array.isArray(entry.review) &&
        entry.review.every((item: Result) => item && Array.isArray(item.options) && typeof item.prompt === 'string'))) return saved
  } catch { /* Ignore an unreadable or outdated snapshot. */ }
  return emptyProgress()
}
