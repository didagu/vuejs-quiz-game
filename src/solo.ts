import { ref, shallowRef } from 'vue'
import { mixDeck } from '../shared/sample.ts'
import type { Card, State } from '../shared/protocol.ts'
import { deck } from '../shared/questions.ts'
import { defaultSettings, geoPacks, isFiltered, type QuizSettings } from '../shared/settings.ts'
import { quizDeckSource } from '../shared/telemetry.ts'
import { trackQuizAttempt } from './telemetry.ts'

function isCard(value: unknown, settings: QuizSettings): value is Card {
  if (!value || typeof value !== 'object') return false
  const card = value as Partial<Card>
  const hasText = (text: unknown) => typeof text === 'string' && text.trim().length > 0
  const source = settings.edition === 'ng' ? 'naija' : settings.edition === 'geo' ? 'geography' : 'trivia'
  const sourceMatches = card.source === source && (source === 'trivia' ||
    typeof card.reference === 'string' && card.reference.startsWith('https://'))
  const needsFlag = source === 'geography' && card.category === geoPacks.flags
  if (needsFlag) {
    if (typeof card.flag !== 'string' || !/^[a-z]{2}$/.test(card.flag)) return false
  } else if (card.flag !== undefined) return false
  return sourceMatches && hasText(card.category) && hasText(card.prompt) &&
    hasText(card.explanation) && Array.isArray(card.options) && card.options.length === 4 &&
    card.options.every(hasText) && new Set(card.options).size === 4 &&
    typeof card.correct === 'number' && Number.isInteger(card.correct) && card.correct >= 0 && card.correct < 4
}

async function fetchCards(signal: AbortSignal, settings: QuizSettings): Promise<Card[] | undefined> {
  try {
    const query = isFiltered(settings) ? '?' + new URLSearchParams({ settings: JSON.stringify(settings) }) : ''
    const response = await fetch('/api/solo' + query, { signal })
    if (!response.ok) return
    const data: unknown = await response.json()
    if (Array.isArray(data)) return data.slice(0, 25).filter(card => isCard(card, settings))
  } catch {
    return undefined
  }
}

export function useSolo() {
  const solo = ref<Solo>()
  const pending = shallowRef<AbortController>()
  const recent: string[] = []

  const notice = ref('')
  const offer = shallowRef<{
    cards: Card[]; settings: QuizSettings; history: string[]; track: ReturnType<typeof trackQuizAttempt>
  }>()

  function clearOffer() {
    notice.value = ''
    offer.value = undefined
  }

  function acceptSolo() {
    if (!offer.value) return
    const { cards, settings, history, track } = offer.value
    recent.splice(0, recent.length, ...history)
    solo.value = new Solo(settings.seconds, undefined, cards, () => {
      track({ event: 'quiz_finished', rounds: cards.length })
    })
    clearOffer()
  }

  async function startSolo(timed: boolean, customSettings?: QuizSettings) {
    if (pending.value) return
    clearOffer()
    const request = new AbortController()
    pending.value = request
    const settings = customSettings ?? { ...defaultSettings(false), seconds: timed ? 15 : 0 }
    const track = trackQuizAttempt(customSettings ? 'custom' : 'quick')
    const requestedAt = performance.now()
    track({ event: 'quiz_start_requested' })
    const timeout = setTimeout(() => request.abort(), 3000)
    const remote = await fetchCards(request.signal, settings)
    clearTimeout(timeout)
    // Leaving the screen cancels the game. A timeout still starts a local quiz.
    if (pending.value !== request) return
    pending.value = undefined
    const history = [...recent]
    const cards = mixDeck(remote ?? [], isFiltered(settings) ? [] : deck(24), settings.count, history)
    const durationMs = Math.round(performance.now() - requestedAt)
    if (!cards.length) {
      track({ event: 'quiz_start_resolved', outcome: remote ? 'no_matches' : 'error', durationMs })
      notice.value = 'No matching questions are available right now. Try broader filters or Quick Play.'
      return
    }
    const shorter = cards.length < settings.count
    track({
      event: 'quiz_start_resolved', outcome: shorter ? 'shorter_offered' : 'started',
      durationMs, rounds: cards.length, deckSource: quizDeckSource(cards),
    })
    offer.value = { cards, settings, history, track }
    if (shorter) {
      notice.value = `Only ${cards.length} of ${settings.count} questions are ready. Play a shorter quiz or change your filters.`
      return
    }
    acceptSolo()
  }

  function cancelSolo() {
    clearOffer()
    pending.value?.abort()
    pending.value = undefined
    solo.value = undefined
  }

  return { solo, pending, startSolo, cancelSolo, offer, notice, acceptSolo, clearOffer }
}

export class Solo {
  readonly state: State

  constructor(
    timed: boolean | number = false,
    private readonly clock = () => performance.now(),
    private readonly cards = deck(10),
    private readonly onFinish?: () => void,
  ) {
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
      duration: typeof timed === 'number' ? timed * 1000 : timed ? 15_000 : 0,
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
    this.state.reference = card.reference
    this.state.phase = 'reveal'
  }

  next(): void {
    if (this.state.phase !== 'reveal') return

    if (this.state.round === this.state.total) {
      this.state.phase = 'finished'
      this.onFinish?.()
      return
    }

    this.state.round += 1
    this.showQuestion()
  }

  private showQuestion(): void {
    const { category, prompt, options, source, flag } = this.cards[this.state.round - 1]
    this.state.roundId = `solo-${this.state.round}`
    this.state.question = { category, prompt, options, source, flag }
    this.state.now = this.clock()
    this.state.deadline = this.state.duration ? this.state.now + this.state.duration : 0
    this.state.choice = null
    delete this.state.correct
    delete this.state.explanation
    delete this.state.reference
    this.state.players[0].answered = false
    this.state.phase = 'question'
  }
}
