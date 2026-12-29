import type { QuizSettings } from './settings.ts'

export interface Question {
  source?: 'trivia' | 'naija' | 'geography'
  flag?: string
  category: string
  prompt: string
  options: string[]
}
export interface Card extends Question { correct: number; explanation: string; reference?: string }
export interface Player { id: string; name: string; score: number; online: boolean; answered: boolean }
export interface State {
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
  review?: Array<Pick<Card, 'prompt' | 'flag' | 'explanation' | 'reference'> & { answer: string }>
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
  | { type: 'create' | 'join'; name: string }
  | { type: 'resume'; token: string }
export type Command = Handshake
  | { type: 'configure'; settings: QuizSettings }
  | { type: 'start' | 'leave' }
  | { type: 'answer'; roundId: string; choice: number }
export type ServerMessage = ({ type: 'ack' } & Reply) | { type: 'state'; state: State }
