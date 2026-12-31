import { strict as assert } from 'node:assert'
import test from 'node:test'
import { unstable_dev } from 'wrangler'
import { dailyQuiz } from '../server/daily.ts'
import { modeFor } from '../server/mode.ts'
import { deck } from '../shared/questions.ts'
import { sample } from '../shared/sample.ts'
import { publicCard, type Challenge, type Daily } from '../shared/social.ts'

test('daily Naija changes at Lagos midnight and only draws from solo', () => {
  const midnight = Date.parse('2026-06-02T23:00:00Z')
  const quiz = dailyQuiz(midnight)
  assert.equal(quiz.day, '2026-06-03')
  assert.deepEqual(quiz, dailyQuiz(midnight + 86399999))
  assert.notDeepEqual(quiz.cards, dailyQuiz(midnight - 1).cards)
  assert.equal(new Set(quiz.cards.map(c => c.prompt)).size, 10)
  assert(quiz.cards.every(c => c.source === 'naija' && modeFor(c.prompt) === 'solo'))
})

test('only genuine solo cards can be shared and reshared without player data', async t => {
  const worker = await unstable_dev('server/index.ts', { port: 0, local: true, persist: false,
    logLevel: 'error', experimental: { disableExperimentalWarning: true, disableDevRegistry: true } })
  t.after(() => worker.stop())
  const origin = 'http://' + worker.address + ':' + worker.port
  const daily = await (await fetch(origin + '/api/daily')).json() as Daily
  const cards = sample([...daily.cards, ...deck(2)], 12)
  function send(items: unknown[], score = 3, from = origin, points?: number) {
    return fetch(origin + '/api/challenges', { method: 'POST',
      headers: { Origin: from, 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards: items, score, points, seconds: 15 }) })
  }
  assert.equal((await send(cards, 13)).status, 400)
  assert.equal((await send(cards, 1, 'https://elsewhere.test')).status, 403)
  assert.equal((await send(cards.map(c => ({ ...c, reference: 'https://elsewhere.test' })))).status, 400)
  assert.equal((await send([...cards, cards[0]])).status, 400)
  const created = await send(cards.map(c => ({ ...c, name: 'Ada', choice: 3 })))
  assert.equal(created.status, 201)
  const { id } = await created.json() as { id: string }
  const result = await (await fetch(origin + '/api/challenges/' + id)).json() as Challenge
  assert.deepEqual(result.cards.map(publicCard), cards.map(publicCard))
  assert(!result.cards.some(c => 'name' in c || 'choice' in c))
  assert.equal(result.score, 3)
  assert.equal(result.seconds, 15)
  assert.equal(result.points, undefined)
  for (const invalid of [299, 600.5, 601]) assert.equal((await send(cards, 3, origin, invalid)).status, 400)
  const timed = await send(cards, 3, origin, 472)
  assert.equal(timed.status, 201)
  const { id: timedId } = await timed.json() as { id: string }
  const challenge = await (await fetch(origin + '/api/challenges/' + timedId)).json() as Challenge
  assert.equal(challenge.points, 472)
  assert.equal(challenge.score, 3)
  assert(result.expires > Date.now())
  assert.equal((await send(result.cards, 5)).status, 201)
})
