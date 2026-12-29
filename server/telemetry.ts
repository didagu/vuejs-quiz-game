import type { QuizEvent } from '../shared/telemetry.ts'

const maxBytes = 512
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function logQuizEvent(event: QuizEvent) {
  console.log(JSON.stringify(event))
}

function parseSoloEvent(value: unknown): QuizEvent | undefined {
  if (!value || typeof value !== 'object') return
  const { event, attemptId, mode, outcome, durationMs, rounds, deckSource } = value as Partial<QuizEvent>
  if (typeof attemptId !== 'string' || !uuid.test(attemptId) || (mode !== 'quick' && mode !== 'custom')) return
  const common = { attemptId, mode }
  const validRounds = typeof rounds === 'number' && Number.isInteger(rounds) && rounds >= 1 && rounds <= 20

  switch (event) {
    case 'quiz_start_requested':
      return { event, ...common }
    case 'quiz_start_resolved':
      if (outcome !== 'started' && outcome !== 'shorter_offered' && outcome !== 'no_matches' && outcome !== 'error') return
      if (typeof durationMs !== 'number' || !Number.isInteger(durationMs) || durationMs < 0 || durationMs > 60_000) return
      if (rounds !== undefined && !validRounds) return
      if (deckSource !== undefined && deckSource !== 'provider' && deckSource !== 'local' && deckSource !== 'mixed') return
      return { event, ...common, outcome, durationMs, rounds, deckSource }
    case 'quiz_finished':
      if (!validRounds) return
      return { event, ...common, rounds }
  }
}

export async function receiveSoloTelemetry(request: Request, origin: string) {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
  if (request.headers.get('Origin') !== origin) return new Response(null, { status: 403 })
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return new Response(null, { status: 415 })
  }
  if (Number(request.headers.get('Content-Length')) > maxBytes) return new Response(null, { status: 413 })

  const reader = request.body?.getReader()
  if (!reader) return new Response(null, { status: 400 })
  const buffer = new Uint8Array(maxBytes)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => {})
        return new Response(null, { status: 413 })
      }
      buffer.set(value, size)
      size += value.byteLength
    }
    const event = parseSoloEvent(JSON.parse(new TextDecoder().decode(buffer.subarray(0, size))))
    if (!event) return new Response(null, { status: 400 })
    logQuizEvent(event)
    return new Response(null, { status: 204 })
  } catch {
    return new Response(null, { status: 400 })
  }
}
