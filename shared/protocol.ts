import type { Cell } from './nearby.ts'
import type { QuizSettings } from './settings.ts'

export interface Question {
  questionId?: string
  revision?: number
  source?: 'curated' | 'trivia' | 'naija' | 'geography'
  flag?: string
  category: string
  prompt: string
  options: string[]
}
export interface Card extends Question { correct: number; explanation: string; reference?: string }
export const avatars = ['⚡', '🦁', '🐯', '🐼', '🐸', '🚀', '🦊', '🐙', '🦄', '🐝', '🦅', '🐢']
export const reactions = ['👏', '🔥', '😂', '🤯', '❤️', '🎉']
export const revealOptions = [0, 4, 8, 15]
export interface Rules {
  mode: 'classic' | 'teams' | 'coop'
  goal: number // percentage of correct answers
  revealSeconds: number
  suddenDeath: boolean
}
export const defaultRules: Rules = { mode: 'classic', goal: 70, revealSeconds: 4, suddenDeath: false }
export type Team = 'Blue' | 'Gold'
export interface Player {
  id: string
  name: string
  score: number
  online: boolean
  answered: boolean
  ready?: boolean
  waiting?: boolean
  spectator?: boolean
  avatar?: string
  team?: Team
  streak?: number
  reaction?: string
}
export interface Review extends Card {
  points?: number
  answer: string
  choice: number | null
  status: 'correct' | 'wrong' | 'missed' | 'waiting'
}
export interface State {
  nearby?: boolean
  points?: number
  recent?: string[]
  settings?: QuizSettings
  available?: number
  code: string
  host: string
  me: string
  players: Player[]
  phase: 'lobby' | 'question' | 'reveal' | 'finished' | 'countdown'
  round: number // one-based
  total: number
  roundId: string
  question?: Question
  review?: Review[]
  rules?: Rules
  standings?: Player[]
  awards?: { title: string; name: string; value: string }[]
  teams?: { name: Team; score: number }[]
  coop?: { correct: number; attempts: number; goal: number }
  paused?: boolean
  tieBreak?: boolean
  distribution?: number[]
  choice: number | null
  correct?: number
  explanation?: string
  reference?: string
  deadline: number
  now: number
  duration: number // ms
}
export type Session = { code: string; token: string }
export type Reply = { error?: string; session?: Session }

export type Handshake =
  | { type: 'create' | 'join'; name: string; avatar?: string; spectator?: boolean }
  | { type: 'resume'; token: string }
export type Command = Handshake
  | { type: 'nearby'; cell: Cell | null }
  | { type: 'configure'; settings: QuizSettings }
  | { type: 'start' | 'leave' | 'pause' | 'continue' | 'reopen' }
  | { type: 'rules'; rules: Rules }
  | { type: 'remove' | 'transfer'; id: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'react'; reaction: string }
  | { type: 'profile'; avatar?: string; spectator?: boolean; team?: Team }
  | { type: 'answer'; roundId: string; choice: number }
export type ServerMessage = ({ type: 'ack' } & Reply) | { type: 'state'; state: State }
