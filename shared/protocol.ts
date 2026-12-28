export interface Question {
  category: string
  prompt: string
  options: string[]
}
export interface Card extends Question { correct: number; explanation: string }
export interface Player { id: string; name: string; score: number; online: boolean; answered: boolean }
export interface State {
  code: string
  host: string
  me: string
  players: Player[]
  phase: 'lobby' | 'question' | 'reveal' | 'finished'
  round: number // one-based
  total: number
  roundId: string
  question?: Question
  choice: number | null
  correct?: number
  explanation?: string
  deadline: number
  now: number
  duration: number // ms
}
export type Session = { code: string; token: string }
export type Reply = { error?: string; session?: Session }
type Ack = (reply: Reply) => void
export interface ClientEvents {
  create: (name: string, ack: Ack) => void
  join: (data: {name: string; code: string}, ack: Ack) => void
  resume: (data: Session, ack: Ack) => void
  start: (ack: Ack) => void
  answer: (data: {roundId: string; choice: number}, ack: Ack) => void
  leave: (ack: Ack) => void
}
export interface ServerEvents { state: (state: State) => void }
