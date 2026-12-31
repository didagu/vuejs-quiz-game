import { DurableObject } from 'cloudflare:workers'
import { deck } from '../shared/questions.ts'
import { cardKey, sample } from '../shared/sample.ts'
import { publicCard, type Challenge, type ShareCard } from '../shared/social.ts'
import { dailyQuiz } from './daily.ts'

export interface ChallengeEnv { CHALLENGES: DurableObjectNamespace<QuizChallenge> }

export class QuizChallenge extends DurableObject {
  keyBytes() {
    const kv = this.ctx.storage.kv
    const stored = kv.get<Uint8Array>('key')
    if (stored) return stored
    const key = crypto.getRandomValues(new Uint8Array(32))
    kv.put('key', key)
    return key
  }

  async save(challenge: Challenge) {
    await this.ctx.storage.setAlarm(challenge.expires)
    this.ctx.storage.kv.put('quiz', challenge)
  }

  read() {
    const quiz = this.ctx.storage.kv.get<Challenge>('quiz')
    return quiz && quiz.expires > Date.now() ? quiz : null
  }

  async alarm() { await this.ctx.storage.deleteAll() }
}

// One key per deployment, generated lazily. Never accept arbitrary questions,
// source links or explanations from a browser as content for other players.
let cached: CryptoKey | undefined
async function keyFor(env: ChallengeEnv) {
  if (cached) return cached
  const bytes = await env.CHALLENGES.getByName('solo-card-key').keyBytes()
  return cached = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
}

const bytesOf = (card: ShareCard) => new TextEncoder().encode(JSON.stringify(publicCard(card)))

export async function certify(env: ChallengeEnv, cards: ShareCard[]) {
  if (!cards.length) return cards
  try {
    const key = await keyFor(env)
    return await Promise.all(cards.map(async card => {
      const signature = await crypto.subtle.sign('HMAC', key, bytesOf(card))
      return { ...card, proof: btoa(String.fromCharCode(...new Uint8Array(signature))) }
    }))
  } catch {
    // A sharing outage should never prevent normal play.
    return cards
  }
}

async function validate(env: ChallengeEnv, request: Request): Promise<Challenge | undefined> {
  const reader = request.body?.getReader()
  if (!reader) return
  const data = new Uint8Array(48000)
  let used = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    if (used + value.length > data.length) {
      await reader.cancel()
      return
    }
    data.set(value, used)
    used += value.length
  }
  const { cards, score, points, seconds } = JSON.parse(new TextDecoder().decode(data.subarray(0, used))) as Challenge
  if (!Array.isArray(cards) || !cards.length || cards.length > 20 ||
    !Number.isInteger(score) || score < 0 || score > cards.length || ![0, 10, 15, 30, 60].includes(seconds)) return
  if (points !== undefined && (!Number.isInteger(points) || points < score * 100 || points > score * 200)) return
  const local = new Set(deck(24).map(card => JSON.stringify(publicCard(card))))
  const seen = new Set<string>()
  const verified: ShareCard[] = []
  for (const item of cards) {
    if (!Array.isArray(item.options) || item.options.length !== 4 ||
      !Number.isInteger(item.correct) || item.correct < 0 || item.correct > 3) return
    const card = publicCard(item)
    const id = cardKey(card)
    if (seen.has(id)) return
    seen.add(id)
    if (!local.has(JSON.stringify(card))) {
      if (typeof item.proof !== 'string' || item.proof.length !== 44) return
      const signature = Uint8Array.from(atob(item.proof), ch => ch.charCodeAt(0))
      if (!await crypto.subtle.verify('HMAC', await keyFor(env), signature, bytesOf(card))) return
      card.proof = item.proof
    }
    verified.push(card)
  }
  return { cards: verified, seconds, score, points, expires: Date.now() + 7 * 86400000 }
}

export async function socialRoute(request: Request, env: ChallengeEnv, url: URL) {
  const headers = { 'Cache-Control': 'no-store' }
  if (url.pathname === '/api/daily' && request.method === 'GET') {
    const { day, cards } = dailyQuiz()
    return Response.json({ day, cards: await certify(env, cards.map(card => sample([card], 1)[0])) }, { headers })
  }
  if (url.pathname === '/api/challenges' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 })
    if (request.headers.get('Content-Type') !== 'application/json') return new Response(null, { status: 415 })
    const quiz = await validate(env, request).catch(() => undefined)
    if (!quiz) return new Response(null, { status: 400 })
    const id = crypto.randomUUID()
    await env.CHALLENGES.getByName(id).save(quiz)
    return Response.json({ id }, { headers, status: 201 })
  }
  const match = /^\/api\/challenges\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(url.pathname)
  if (match && request.method === 'GET') {
    const quiz = await env.CHALLENGES.getByName(match[1]).read()
    if (quiz) return Response.json(quiz, { headers })
  }
  return new Response(null, { status: 404, headers })
}
