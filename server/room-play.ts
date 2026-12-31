import { avatars, defaultRules, revealOptions, type Card, type Player, type Review, type Rules, type State, type Team } from '../shared/protocol.ts'
import type { QuizSettings } from '../shared/settings.ts'
import { cardKey, historyLimit } from '../shared/sample.ts'

export interface Member extends Player {
  token: string
  socketId?: string
  choice: number | null
  bonus?: number[]
  history?: Array<number | null | 'waiting'>
  offlineAt?: number
  rejoining?: boolean
  reactedAt?: number
}
export interface Room {
  listing?: { socketId: string; until: number }
  code: string
  host: string
  players: Member[]
  cards: Card[]
  recent?: string[]
  settings?: QuizSettings
  prepared?: { cards: Card[]; recent: string[]; reserves?: Card[] }
  phase: State['phase']
  attemptId?: string
  round: number
  roundId: string
  deadline: number
  expiresAt: number
  rules?: Rules
  paused?: boolean
  standings?: Player[]
  awards?: State['awards']
  teams?: State['teams']
  coop?: State['coop']
  reserves?: Card[]
  finalists?: string[]
  secondJoined?: boolean
  games?: number
  distribution?: number[]
}

export function parseRules(value: unknown): Rules | undefined {
  if (!value || typeof value !== 'object') return
  const { mode, goal, revealSeconds, suddenDeath } = value as Rules
  if (mode !== 'classic' && mode !== 'teams' && mode !== 'coop') return
  if (!Number.isInteger(goal) || goal < 1 || goal > 100 || !revealOptions.includes(revealSeconds) ||
      typeof suddenDeath !== 'boolean') return
  return { mode, goal, revealSeconds, suddenDeath: mode === 'classic' && suddenDeath }
}

export function validProfile(data: Record<string, unknown>) {
  return (data.avatar === undefined || typeof data.avatar === 'string' && avatars.includes(data.avatar)) &&
    (data.spectator === undefined || typeof data.spectator === 'boolean') &&
    (data.team === undefined || data.team === 'Blue' || data.team === 'Gold')
}

export function onlinePlayers(room: Room) {
  return room.players.filter(p => p.online && !p.spectator)
}

export function canStart(room: Room) {
  const playing = onlinePlayers(room)
  if (playing.length < 2) return 'At least two online players are needed.'
  if (room.rules?.mode === 'teams' && new Set(playing.map(p => p.team)).size < 2) return 'Both teams need a player.'
}

export function balanceTeam(room: Room, player: Member): Team {
  const peers = onlinePlayers(room).filter(p => p !== player)
  return peers.filter(p => p.team === 'Blue').length * 2 <= peers.length ? 'Blue' : 'Gold'
}

export function eligible(p: Player) {
  return !p.spectator && !p.waiting
}

const hostGraceMs = 10_000
const answerGraceMs = 5_000

// Derive both alarms from the persisted seats. Resuming a seat cancels
// its grace period without leaving a stale timer for a later disconnect.
export function handoffAt(room: Room) {
  const host = room.players.find(p => p.id === room.host)
  if (host?.online || !room.players.some(p => p.online)) return Infinity
  return host?.offlineAt === undefined ? 0 : host.offlineAt + hostGraceMs
}

export function assignHostIfDue(room: Room) {
  if (handoffAt(room) > Date.now()) return false
  room.host = room.players.find(p => p.online)!.id
  return true
}

export function recentlyPlaying(p: Member) {
  return eligible(p) && p.offlineAt !== undefined && Date.now() < p.offlineAt + answerGraceMs
}

export function earlyRevealAt(room: Room) {
  if (room.phase !== 'question') return Infinity
  const playing = onlinePlayers(room).filter(eligible)
  if (!playing.length || playing.some(p => !p.answered)) return Infinity
  const missing = room.players.filter(p => !p.online && (eligible(p) || p.rejoining) && !p.answered && p.offlineAt !== undefined)
  return Math.max(0, ...missing.map(p => p.offlineAt! + answerGraceMs))
}

// Only these fields are shared with peers. Never spread a stored seat into a snapshot.
export function publicPlayers(room: Room): Player[] {
  return room.players.map(({ id, name, score, online, answered, spectator, waiting, avatar, team, streak, ready, reaction }) =>
    ({ id, name, score, online, answered, spectator, waiting, avatar, team, streak, ready, reaction }))
    .sort((a, b) => b.score - a.score)
}

export function resetScores(room: Room) {
  const rules = room.rules ?? defaultRules
  delete room.standings
  delete room.awards
  delete room.finalists
  delete room.paused
  room.teams = rules.mode === 'teams' ? [{ name: 'Blue', score: 0 }, { name: 'Gold', score: 0 }] : undefined
  room.coop = rules.mode === 'coop' ? { correct: 0, attempts: 0, goal: rules.goal } : undefined
  for (const player of room.players) {
    player.score = player.streak = 0
    player.choice = null
    player.answered = player.waiting = player.ready = false
    player.history = []
    player.bonus = []
    delete player.rejoining
    delete player.reaction
  }
}

export function roundPoints(room: Room, member: Member, index: number) {
  return member.history?.[index] === room.cards[index].correct ? 100 + (member.bonus?.[index] ?? 0) : 0
}

export function scoreRound(room: Room) {
  const card = room.cards[room.round - 1]
  room.distribution = card.options.map((_, i) => room.players.filter(p => p.choice === i).length)
  for (const p of room.players) {
    p.history ??= []
    if (!eligible(p)) {
      p.history[room.round - 1] = 'waiting'
      p.streak = 0
      continue
    }
    p.history[room.round - 1] = p.choice
    if (room.coop) room.coop.attempts++
    if (p.choice !== card.correct) {
      p.streak = 0
      continue
    }
    const points = roundPoints(room, p, room.round - 1)
    p.score += points
    p.streak = (p.streak ?? 0) + 1
    const team = room.teams?.find(t => t.name === p.team)
    if (team) team.score += points
    if (room.coop) room.coop.correct++
  }
}

export function personalReview(room: Room, member: Member): Review[] {
  return room.cards.map((card, index) => {
    const selection = member.history?.[index]
    const choice = typeof selection === 'number' ? selection : null
    return {
      ...card, points: roundPoints(room, member, index), answer: card.options[card.correct], choice,
      status: selection === undefined || selection === 'waiting' ? 'waiting'
        : choice === null ? 'missed' : choice === card.correct ? 'correct' : 'wrong',
    }
  })
}

// Only add a reserve card to the deck once we know it will be played.
export function extendTie(room: Room) {
  if (!room.rules?.suddenDeath || !room.reserves?.length) return false
  const candidates = room.players.filter(p => !p.spectator && p.history?.some(c => c !== 'waiting'))
  const high = Math.max(...candidates.map(p => p.score))
  const tied = candidates.filter(p => p.score === high)
  if (tied.length < 2 || !tied.every(p => p.online && eligible(p))) return false
  room.finalists = tied.map(p => p.id)
  const card = room.reserves.shift()!
  room.cards.push(card)
  const key = cardKey(card)
  room.recent = [...(room.recent ?? []).filter(k => k !== key), key].slice(-historyLimit)
  return true
}

// Award ties jointly. Compare halves and comebacks only for players who
// participated from the start, so late joiners don't earn artificial deficits.
export function performanceAwards(room: Room): NonNullable<State['awards']> {
  const awards: NonNullable<State['awards']> = []
  const rounds = room.cards.length
  const split = Math.floor(rounds / 2)
  const stats = room.players.filter(p => !p.spectator).map(p => {
    const totals: number[] = []
    let score = 0, first = 0, run = 0, longest = 0, correct = 0, full = true
    room.cards.forEach((card, i) => {
      const answer = p.history?.[i]
      if (answer === 'waiting' || answer === undefined) full = false
      if (answer === card.correct) {
        correct++
        longest = Math.max(longest, ++run)
      } else run = 0
      if (i + 1 === split) first = correct
      score += roundPoints(room, p, i)
      totals.push(score)
    })
    const consistency = full && split ? Math.min(first / split, (correct - first) / (rounds - split)) : 0
    return { name: p.name, totals, score, longest, consistency, full, comeback: 0 }
  })
  const high = Math.max(...stats.map(p => p.score))
  for (const player of stats) {
    if (!player.full || player.score !== high) continue
    for (const other of stats) {
      player.totals.forEach((total, i) => {
        player.comeback = Math.max(player.comeback, other.totals[i] - total)
      })
    }
  }
  function award(title: string, field: 'longest' | 'consistency' | 'comeback', format: (value: number) => string) {
    const best = Math.max(...stats.map(p => p[field]))
    if (best <= 0) return
    const name = stats.filter(p => p[field] === best).map(p => p.name).join(', ')
    awards.push({ title, name, value: format(best) })
  }
  award('Longest streak', 'longest', n => `${n} in a row`)
  award('Most consistent', 'consistency', n => `At least ${Math.floor(n * 100)}% in each half`)
  award('Comeback', 'comeback', n => `Caught up from ${n} points behind`)
  return awards
}
