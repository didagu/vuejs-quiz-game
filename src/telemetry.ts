import type { QuizEvent } from '../shared/telemetry.ts'

export function trackQuizAttempt(mode: QuizEvent['mode']) {
  let attemptId: QuizEvent['attemptId'] | undefined
  try {
    attemptId = globalThis.crypto?.randomUUID?.()
  } catch { /* Play without telemetry if an attempt ID is unavailable. */ }

  return (event: Omit<QuizEvent, 'attemptId' | 'mode'>) => {
    if (!attemptId) return
    try {
      void fetch('/api/telemetry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...event, attemptId, mode }),
        credentials: 'omit',
        keepalive: true,
      }).catch(() => {})
    } catch { /* Telemetry must never interrupt play. */ }
  }
}
