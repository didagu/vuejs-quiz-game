import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { flags, geographyCards, stateCard, states, worldCard } from '../server/geography.ts'
import { catalogue } from '../server/catalogue.ts'
import { world } from '../server/world.ts'
import { cardKey, mixDeck, sample } from '../shared/sample.ts'
import { defaultSettings, describeSettings, geoPacks, isFiltered, parseSettings, type QuizSettings } from '../shared/settings.ts'
import type { Card } from '../shared/protocol.ts'
import { Solo } from '../src/solo.ts'

const geo: QuizSettings = { ...defaultSettings(true), edition: 'geo', count: 20 }
const formats = ['flags', 'countries', 'capitals'] as const

test('Geography settings default to World mix and exclude incompatible filters', () => {
  assert.equal(parseSettings(geo, true)?.pack, 'world')
  assert.equal(isFiltered(geo), true)
  for (const [pack, label] of Object.entries(geoPacks)) {
    const settings = parseSettings({ ...geo, pack }, true)
    assert.ok(settings)
    assert.ok(describeSettings(settings).includes(label))
    assert.equal(parseSettings({ ...settings, edition: 'global' }, true), undefined)
    assert.equal(parseSettings({ ...settings, edition: 'ng' }, true), undefined)
  }
  for (const invalid of [
    { tags: ['place:capital-cities'] }, { categories: ['geography'] }, { pack: 'general' },
    { pack: '__proto__' }, { pack: 'nigeria', difficulties: ['easy'] },
  ]) assert.equal(parseSettings({ ...geo, ...invalid }, true), undefined)
})

function verifyAnswer(card: Card, answer: string) {
  const [shuffled] = sample([card], 1)
  assert.equal(new Set(shuffled.options).size, 4)
  assert.equal(shuffled.options[shuffled.correct], answer)
  const solo = new Solo(false, () => 0, [shuffled])
  assert.equal(solo.state.question?.flag, card.flag)
  assert.equal(solo.state.correct, undefined)
  assert.equal(solo.state.reference, undefined)
  solo.answer(shuffled.options.indexOf(answer))
  assert.equal(solo.state.players[0].score, 200)
  assert.match(solo.state.reference ?? '', /^https:\/\//)
}

test('every world card has its image or text clue, distinct options and the right shuffled answer', () => {
  assert.equal(world.length, 156)
  const keys = new Set<string>()
  for (const row of world) {
    const [code, country, capital] = row
    assert.match(code, /^[a-z]{2}$/)
    assert.match(readFileSync(`dist/flags/${code}.svg`, 'utf8'), /<svg /)
    for (const format of formats) {
      const card = worldCard(row, format)
      assert.equal(card.flag, format === 'flags' ? code : undefined)
      if (format !== 'flags') assert.ok(card.prompt.includes(format === 'countries' ? capital : country))
      verifyAnswer(card, format === 'capitals' ? capital : country.replace(/^the /, ''))
      assert.ok(!keys.has(cardKey(card)))
      keys.add(cardKey(card))
    }
  }
})

test('every state is playable in opposite directions and Abuja is excluded', () => {
  assert.equal(states.length, 36)
  const prompts = new Set<string>()
  for (const row of states) {
    const [state, capital] = row
    assert.notEqual(capital, 'Abuja')
    const solo = stateCard(row, 'solo')
    const live = stateCard(row, 'live')
    assert.notEqual(solo.prompt, live.prompt)
    for (const card of [solo, live]) {
      prompts.add(card.prompt)
      const askCapital = card.prompt.startsWith('What')
      assert.ok(card.prompt.includes(askCapital ? state : capital))
      verifyAnswer(card, askCapital ? capital : state)
    }
  }
  assert.equal(prompts.size, 72)
})

test('each mode can fill long games at every level and even a short world mix includes all three formats', () => {
  for (const mode of ['live', 'solo'] as const) {
    for (const level of ['easy', 'medium', 'hard']) {
      const pool = world.filter(([, , , difficulty]) => difficulty === level)
      for (const pack of [...formats, 'world']) {
        const settings = { ...geo, pack, difficulties: [level] }
        const cards = mixDeck(geographyCards(mode, settings), [], 20, [])
        assert.equal(cards.length, 20)
        for (const card of cards) {
          const answer = card.options[card.correct]
          if (card.flag) assert.ok(flags.some(([code, , difficulty]) => code === card.flag && difficulty === level))
          else assert.ok(pool.some(([, name, capital]) =>
            card.category === geoPacks.capitals ? capital === answer : name.replace(/^the /, '') === answer))
        }
      }
    }
    const mix = mixDeck(geographyCards(mode, { ...geo, count: 5 }), [], 5, [])
    assert.deepEqual(new Set(mix.map(card => card.category)), new Set(formats.map(key => geoPacks[key])))
    assert.equal(mixDeck(geographyCards(mode, { ...geo, pack: 'nigeria' }), [], 20, []).length, 20)
    const flagDeck = geographyCards(mode, { ...geo, pack: 'flags' })
    const recent: string[] = []
    const first = mixDeck(flagDeck, [], 10, recent)
    const second = mixDeck(flagDeck, [], 10, recent)
    assert.equal(new Set([...first, ...second].map(cardKey)).size, 20)
  }
})

test('all 210 flags have artwork, unique answers and no ambiguous lookalike choices', () => {
  const names = new Map(flags.map(([code, name]) => [code, name.replace(/^the /, '')]))
  assert.equal(flags.length, 210)
  assert.equal(names.size, 210)
  assert.equal(new Set(names.values()).size, 210)
  for (const card of geographyCards('live', { ...geo, pack: 'flags' })) {
    assert.match(readFileSync(`dist/flags/${card.flag}.svg`, 'utf8'), /<svg /)
    verifyAnswer(card, names.get(card.flag!)!)
    for (const pair of [['mc', 'id'], ['ro', 'td'], ['nl', 'lu']]) {
      if (pair.includes(card.flag!)) assert.equal(card.options.filter(option => pair.some(code => names.get(code) === option)).length, 1)
    }
  }
})

test('solo and live availability matches playable unique cards through exhaustion at every difficulty', () => {
  for (const mode of ['live', 'solo'] as const) {
    for (const pack of ['flags', 'countries', 'capitals', 'nigeria']) {
      for (let mask = 0; mask < (pack === 'nigeria' ? 1 : 8); mask++) {
        const difficulties = ['easy', 'medium', 'hard'].filter((_, index) => mask & (1 << index))
        const settings = { ...geo, pack, difficulties, freshOnly: true }
        const levels = pack === 'flags' ? flags.map(row => row[2]) : world.map(row => row[3])
        const size = pack === 'nigeria' ? 36 : levels.filter(level => !mask || difficulties.includes(level)).length
        const recent: string[] = []
        for (let remaining = size; remaining >= 0; remaining = Math.max(0, remaining - 20)) {
          const { cards, fresh, total } = catalogue(mode, settings, recent)
          assert.equal(total, size)
          assert.equal(fresh, remaining)
          assert.equal(mixDeck(cards, [], 20, recent, true).length, Math.min(20, remaining))
          if (!remaining) break
        }
        assert.equal(new Set(recent).size, size)
      }
    }
  }
})
