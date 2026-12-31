import { receiveFeedback } from './community.ts'
import { catalogue } from './catalogue.ts'
import { deck as soloDeck } from '../shared/questions.ts'
import { deck as roomDeck } from './questions.ts'
import { cardKey, historyLimit, identify } from '../shared/sample.ts'
import { isFiltered, parseSettings, type QuizSettings } from '../shared/settings.ts'
import { QuizRoom } from './game.ts'
import { receiveSoloTelemetry } from './telemetry.ts'
import { checkLimit, type RequestLimits } from './limits.ts'

import { getCards, type BankEnv } from './bank.ts'
export { QuestionBank } from './bank.ts'
export { QuizRoom }

import { certify, socialRoute, type ChallengeEnv } from './challenges.ts'
export { QuizChallenge } from './challenges.ts'

import { searchNearby, type NearbyEnv } from './nearby.ts'
export { NearbyDirectory } from './nearby.ts'

interface Env extends NearbyEnv, BankEnv, RequestLimits, ChallengeEnv {
  COMMUNITY: D1Database
  ROOMS: DurableObjectNamespace<QuizRoom>
}

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => alphabet[byte % alphabet.length]).join('')
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (url.pathname === '/api/nearby') {
      const limited = await checkLimit(request, env, 'nearby')
      return limited ?? searchNearby(request, env)
    }
    if (url.pathname === '/api/community') {
      const limited = await checkLimit(request, env, 'feedback')
      return limited ?? receiveFeedback(request, env.COMMUNITY)
    }
    if (url.pathname === '/api/daily' || url.pathname.startsWith('/api/challenges')) {
      const limited = await checkLimit(request, env, request.method === 'POST' ? 'challenge' : 'solo')
      return limited ?? socialRoute(request, env, url)
    }
    if (url.pathname === '/api/telemetry') {
      const limited = await checkLimit(request, env, 'telemetry')
      return limited ?? receiveSoloTelemetry(request, url.origin)
    }
    const preview = url.pathname === '/api/availability' && request.method === 'POST'
    if (preview || (url.pathname === '/api/solo' && ['GET', 'POST'].includes(request.method))) {
      const limited = await checkLimit(request, env, 'solo')
      if (limited) return limited
      const live = preview && url.searchParams.get('mode') === 'live'
      let recent: string[] = []
      if (request.method === 'POST') {
        const length = Number(request.headers.get('content-length'))
        if (!length || length > 128 * 1024) return new Response('Invalid length', { status: 400 })
        const ids: unknown = await request.json().catch(() => null)
        if (!Array.isArray(ids) || ids.length > historyLimit ||
            ids.some(id => typeof id !== 'string' || id.length > 64)) {
          return new Response('Invalid history', { status: 400 })
        }
        recent = ids
      }
      const raw = url.searchParams.get('settings')
      let settings: QuizSettings | undefined
      if (raw !== null) {
        try {
          settings = parseSettings(JSON.parse(raw), live)
        } catch {
          return new Response('Invalid settings', { status: 400 })
        }
        if (!settings) return new Response('Invalid settings', { status: 400 })
      }
      if (preview) {
        if (!settings) return new Response('Settings required', { status: 400 })
        if (!settings.edition || settings.edition === 'global') {
          // A deliberate preview reuses the same provider cache as Play.
          const remote = await getCards(env, live ? 'live' : 'solo', settings, recent)
          const local = isFiltered(settings) ? [] : live ? roomDeck(12) : soloDeck(24)
          const pool = new Set([...remote, ...local].map(cardKey))
          const seen = new Set(recent)
          const fresh = [...pool].filter(id => !seen.has(id)).length
          return Response.json({ fresh, total: pool.size }, { headers: { 'Cache-Control': 'no-store' } })
        }
        const { fresh, total } = catalogue(live ? 'live' : 'solo', settings, recent)
        return Response.json({ fresh, total }, { headers: { 'Cache-Control': 'no-store' } })
      }
      return getCards(env, 'solo', settings, recent).then(async cards => Response.json(await certify(env, cards.map(identify)), {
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
    const limited = await checkLimit(request, env, creating ? 'create' : 'connect')
    if (limited) return limited
    const code = creating ? newCode() : route[1]
    const headers = new Headers(request.headers)
    headers.set('X-Quiz-Code', code)
    headers.set('X-Quiz-Create', creating ? '1' : '0')
    return env.ROOMS.getByName(code).fetch(new Request(request, { headers }))
  },
} satisfies ExportedHandler<Env>
