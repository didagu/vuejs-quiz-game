import type { Result, Run } from './progress.ts'
import { getCurrentScope, onScopeDispose, reactive, ref, shallowRef } from 'vue'
import { cardKey, historyLimit, identify, mixDeck } from '../shared/sample.ts'
import type { Card, State } from '../shared/protocol.ts'
import { speedBonus } from '../shared/scoring.ts'
import { deck } from '../shared/questions.ts'
import { defaultSettings, geoPacks, isFiltered, type QuizSettings } from '../shared/settings.ts'
import { quizDeckSource } from '../shared/telemetry.ts'
import { trackQuizAttempt } from './telemetry.ts'

function isCard(value: unknown, settings: QuizSettings): value is Card {
  if (!value || typeof value !== 'object') return false
  const card = value as Partial<Card>
  const hasText = (text: unknown) => typeof text === 'string' && text.trim().length > 0
  const source = settings.edition === 'curated' ? 'curated' : settings.edition === 'ng' ? 'naija' : settings.edition === 'geo' ? 'geography' : 'trivia'
  const sourceMatches = card.source === source && (source === 'trivia' || source === 'curated' ||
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

async function fetchCards(signal: AbortSignal, settings: QuizSettings, recent: string[]): Promise<Card[] | undefined> {
  try {
    const query = isFiltered(settings) ? '?' + new URLSearchParams({ settings: JSON.stringify(settings) }) : ''
    const response = await fetch('/api/solo' + query, recent.length ? { signal, method: 'POST', body: JSON.stringify(recent) } : { signal })
    if (!response.ok) return
    const data: unknown = await response.json()
    if (Array.isArray(data)) return data.slice(0, 25).filter(card => isCard(card, settings))
  } catch {
    return undefined
  }
}

const historyKey = 'quizbolt.solo.history.v1'

function loadHistory(): string[] | undefined {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]')
    if (Array.isArray(saved)) return saved.filter(id => typeof id === 'string' && id.length <= 64).slice(-historyLimit)
  } catch (error) { return error instanceof SyntaxError ? [] : undefined }
  return []
}

export function useSolo() {
  const solo = ref<Solo>()
  const pending = shallowRef<AbortController>()
  const recent = reactive(loadHistory() ?? [])
  let unsaved: string[] = []

  function refreshHistory() {
    const stored = loadHistory()
    if (!stored) return false
    const pendingIds = new Set(unsaved)
    const merged = [...stored.filter(id => !pendingIds.has(id)), ...unsaved].slice(-historyLimit)
    recent.splice(0, recent.length, ...merged)
    return true
  }

  if (typeof window !== 'undefined' && getCurrentScope()) {
    const sync = (event: StorageEvent) => {
      if (event.key === historyKey || event.key === null) refreshHistory()
    }
    window.addEventListener('storage', sync)
    onScopeDispose(() => window.removeEventListener('storage', sync))
  }

  const notice = ref('')
  const offer = shallowRef<{
    cards: Card[]; settings: QuizSettings; track: ReturnType<typeof trackQuizAttempt>
  }>()

  function clearOffer() {
    notice.value = ''
    offer.value = undefined
  }

  async function acceptSolo() {
    const selected = offer.value
    if (!selected || pending.value) return
    const request = new AbortController()
    pending.value = request
    let started = false
    function commit() {
      started = true
      if (pending.value !== request || offer.value !== selected || !selected) return
      const { cards, settings, track } = selected
      const readable = refreshHistory()
      if (settings.freshOnly && cards.some(card => recent.includes(cardKey(card)))) {
        clearOffer()
        notice.value = 'Some questions were played in another tab. Start again for fresh questions.'
        return
      }
      // Append just this deal, never the snapshot from when the offer was made.
      const ids = cards.map(cardKey)
      const next = [...recent.filter(id => !ids.includes(id)), ...ids].slice(-historyLimit)
      recent.splice(0, recent.length, ...next)
      unsaved = [...unsaved.filter(id => !ids.includes(id)), ...ids].slice(-historyLimit)
      if (readable) {
        try {
          localStorage.setItem(historyKey, JSON.stringify(next))
          unsaved = []
        } catch { /* Retry the unsaved deals with the next game. */ }
      }
      solo.value = new Solo(settings.seconds, undefined, cards, () => {
        track({ event: 'quiz_finished', rounds: cards.length })
      })
      clearOffer()
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        await navigator.locks.request(historyKey, commit)
      } else commit()
    } catch (error) {
      if (started) throw error
      commit()
    } finally {
      if (pending.value === request) pending.value = undefined
    }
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
    refreshHistory()
    const remote = await fetchCards(request.signal, settings, recent)
    clearTimeout(timeout)
    // Leaving the screen cancels the game. A timeout still starts a local quiz.
    if (pending.value !== request) return
    pending.value = undefined
    refreshHistory()
    const history = [...recent]
    const local = isFiltered(settings) ? [] : deck(24)
    const cards = mixDeck(remote ?? [], local, settings.count, history, settings.freshOnly)
    const durationMs = Math.round(performance.now() - requestedAt)
    if (!cards.length) {
      track({ event: 'quiz_start_resolved', outcome: remote ? 'no_matches' : 'error', durationMs })
      notice.value = settings.freshOnly && (remote?.length || local.length)
        ? 'No fresh questions left. Turn off Fresh only or change the filters.'
        : 'No matching questions are available right now. Try broader filters or Quick Play.'
      return
    }
    const shorter = cards.length < settings.count
    offer.value = { cards, settings, track }
    if (!shorter) {
      await acceptSolo()
      if (pending.value) return
      if (!solo.value) {
        if (notice.value) track({ event: 'quiz_start_resolved', outcome: 'no_matches', durationMs })
        return
      }
    }
    track({
      event: 'quiz_start_resolved', outcome: shorter ? 'shorter_offered' : 'started',
      durationMs, rounds: cards.length, deckSource: quizDeckSource(cards),
    })
    if (shorter) {
      notice.value = `Only ${cards.length} of ${settings.count} questions are ready. Play a shorter quiz or change your filters.`
    }
  }

  function cancelSolo() {
    clearOffer()
    pending.value?.abort()
    pending.value = undefined
    solo.value = undefined
  }

  return { recent, solo, pending, startSolo, cancelSolo, offer, notice, acceptSolo, clearOffer }
}

export class Solo {
  readonly state: State
  readonly id = globalThis.crypto?.randomUUID?.() ?? String(Date.now())
  private readonly review: Result[] = []

  constructor(
    timed: boolean | number = false,
    private readonly clock = () => performance.now(),
    private readonly cards = deck(10),
    private readonly onFinish?: () => void,
    readonly run?: Run,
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
    const now = this.clock()
    this.expire(now)
    const card = this.cards[this.state.round - 1]
    if (this.state.phase !== 'question' || !Number.isInteger(choice) || choice < 0 || choice >= card.options.length) return

    this.reveal(choice, now)
  }

  expire(now = this.clock()): void {
    if (this.state.phase === 'question' && this.state.duration && now >= this.state.deadline) {
      this.reveal(null, now)
    }
  }

  private reveal(choice: number | null, now: number): void {
    const card = this.cards[this.state.round - 1]
    const player = this.state.players[0]
    // Untimed questions keep accepting answers after the bonus window closes.
    const duration = this.state.duration || 15_000
    const remaining = this.state.now + duration - now
    const points = choice === card.correct ? 100 + speedBonus(remaining, duration) : 0
    this.state.points = points
    player.score += points
    this.review.push({ ...card, choice, points, answer: card.options[card.correct],
      status: choice === null ? 'missed' : choice === card.correct ? 'correct' : 'wrong' })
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
      delete this.state.points
      this.state.review = this.review
      this.state.phase = 'finished'
      this.onFinish?.()
      return
    }

    this.state.round += 1
    this.showQuestion()
  }

  private showQuestion(): void {
    const { category, prompt, options, source, flag, questionId, revision } = identify(this.cards[this.state.round - 1])
    this.state.roundId = `solo-${this.state.round}`
    this.state.question = { category, prompt, options, source, flag, questionId, revision }
    this.state.now = this.clock()
    this.state.deadline = this.state.duration ? this.state.now + this.state.duration : 0
    this.state.choice = null
    delete this.state.points
    delete this.state.correct
    delete this.state.explanation
    delete this.state.reference
    this.state.players[0].answered = false
    this.state.phase = 'question'
  }
}
