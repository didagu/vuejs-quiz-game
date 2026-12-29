import type { Card, State } from '../shared/protocol.ts'
import { deck } from '../shared/questions.ts'

const SOLO_DURATION = 15_000

export class Solo {
  readonly state: State
  private readonly cards: Card[]

  constructor(timed = false, private readonly clock = () => performance.now()) {
    this.cards = deck(10)
    this.state = {
      code: '',
      host: 'solo',
      me: 'solo',
      players: [{ id: 'solo', name: 'You', score: 0, answered: false, online: true }],
      phase: 'question',
      round: 1,
      total: this.cards.length,
      roundId: '',
      choice: null,
      deadline: 0,
      now: 0,
      duration: timed ? SOLO_DURATION : 0,
    }
    this.showQuestion()
  }

  answer(choice: number): void {
    this.expire()
    const card = this.cards[this.state.round - 1]
    if (this.state.phase !== 'question' || !Number.isInteger(choice) || choice < 0 || choice >= card.options.length) return

    this.reveal(choice)
  }

  expire(): void {
    if (this.state.phase === 'question' && this.state.duration && this.clock() >= this.state.deadline) {
      this.reveal(null)
    }
  }

  private reveal(choice: number | null): void {
    const card = this.cards[this.state.round - 1]
    const player = this.state.players[0]
    if (choice === card.correct) player.score += 100
    player.answered = true
    this.state.choice = choice
    this.state.correct = card.correct
    this.state.explanation = card.explanation
    this.state.phase = 'reveal'
  }

  next(): void {
    if (this.state.phase !== 'reveal') return

    if (this.state.round === this.state.total) {
      this.state.phase = 'finished'
      return
    }

    this.state.round += 1
    this.showQuestion()
  }

  private showQuestion(): void {
    const { category, prompt, options } = this.cards[this.state.round - 1]
    this.state.roundId = `solo-${this.state.round}`
    this.state.question = { category, prompt, options }
    this.state.now = this.clock()
    this.state.deadline = this.state.duration ? this.state.now + this.state.duration : 0
    this.state.choice = null
    delete this.state.correct
    delete this.state.explanation
    this.state.players[0].answered = false
    this.state.phase = 'question'
  }
}
