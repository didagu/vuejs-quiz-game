import { parseSettings, type QuizSettings } from '../shared/settings.ts'
import { QuizRoom } from './game.ts'
import { receiveSoloTelemetry } from './telemetry.ts'

import { getCards, type BankEnv } from './bank.ts'
export { QuestionBank } from './bank.ts'
export { QuizRoom }

interface Env extends BankEnv {
  ROOMS: DurableObjectNamespace<QuizRoom>
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => alphabet[byte % alphabet.length]).join('')
}

export default {
  fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/telemetry') return receiveSoloTelemetry(request, url.origin)
    if (url.pathname === '/api/solo' && request.method === 'GET') {
      const raw = url.searchParams.get('settings')
      let settings: QuizSettings | undefined
      if (raw !== null) {
        try {
          settings = parseSettings(JSON.parse(raw), false)
        } catch {
          return new Response('Invalid settings', { status: 400 })
        }
        if (!settings) return new Response('Invalid settings', { status: 400 })
      }
      return getCards(env, 'solo', settings).then(cards => Response.json(cards, {
        headers: { 'Cache-Control': 'no-store' },
      }))
    }
    const route = /^\/ws\/(new|[A-Z0-9]{6})$/.exec(url.pathname)
    if (!route) return new Response('Not found', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 })
    }
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin) return new Response('Origin mismatch', { status: 403 })

    const creating = route[1] === 'new'
    const code = creating ? newCode() : route[1]
    const headers = new Headers(request.headers)
    headers.set('X-Quiz-Code', code)
    headers.set('X-Quiz-Create', creating ? '1' : '0')
    return env.ROOMS.getByName(code).fetch(new Request(request, { headers }))
  },
} satisfies ExportedHandler<Env>
