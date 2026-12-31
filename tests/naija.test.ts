import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import catalogue from '../generated/ng.json' with { type: 'json' }
import { questions } from './naija-source.ts'
import { matches, naijaCards, pools, toCard } from '../server/naija.ts'
import { modeFor } from '../server/mode.ts'
import { defaultSettings, describeSettings, isFiltered, ngCategories, ngPacks, parseSettings, type QuizSettings } from '../shared/settings.ts'
import { mixDeck, promptKey, sample } from '../shared/sample.ts'
import { Solo } from '../src/solo.ts'
import { deck as localSolo } from '../shared/questions.ts'
import { deck as localLive } from '../server/questions.ts'

const ng: QuizSettings = { ...defaultSettings(true), edition: 'ng' }
const normalize = (s: string) => promptKey(s.normalize('NFKD').replace(/\p{M}/gu, ''))

test('Naija catalogue has exactly 3,000 distinct facts and prompts with sources and valid choices', () => {
  assert.equal(questions.length, 3000)
  const prompts = new Set([...localSolo(24), ...localLive(12)].map(q => normalize(q.prompt)))
  const facts = new Set<string>()
  const explanations = new Set<string>()
  for (const q of questions) {
    const context = q.fact + ' ' + q.prompt
    for (const [keys, value] of [[prompts, q.prompt], [facts, q.fact], [explanations, q.explanation]] as const) {
      const key = normalize(value)
      assert.ok(key && !keys.has(key), 'Empty or duplicate: ' + context)
      keys.add(key)
    }
    assert.ok(q.prompt.length <= 230 && q.explanation.length <= 400, context)
    assert.equal(new URL(q.source).protocol, 'https:', context)
    assert.ok(Object.hasOwn(ngCategories, q.category), context)
    assert.ok(Object.hasOwn(ngPacks, q.pack), context)
    assert.ok(['easy', 'medium', 'hard'].includes(q.difficulty), context)
    const choices = [q.answer, ...q.wrong]
    assert.equal(choices.length, 4, context)
    assert.equal(new Set(choices.map(normalize)).size, 4, context)
    for (const value of choices) assert.ok(normalize(value) && value.length <= 100, context)
    for (const value of [...choices, q.prompt, q.explanation]) {
      assert.equal(value.trim(), value, context)
      assert.doesNotMatch(value, /[\r\n\t|]| {2}|&(?:amp|quot|#\d+);/, context)
    }
  }
})

const rows = new Map([...pools.solo, ...pools.live].map(row => [row[0], row]))

test('packed rows preserve every source field used in play and the Unicode mode split', () => {
  assert.equal(catalogue.version, 1)
  assert.deepEqual([...catalogue.sources].sort(), [...new Set(questions.map(q => q.source))].sort())
  const remaining = new Map(questions.map(q => [q.prompt, q]))
  for (const mode of ['solo', 'live'] as const) {
    for (const row of pools[mode]) {
      const q = remaining.get(row[0])
      assert.ok(q, 'Unexpected or repeated prompt: ' + row[0])
      remaining.delete(q.prompt)
      assert.equal(modeFor(q.prompt), mode, q.fact)
      assert.deepEqual(row, [
        q.prompt, q.answer, ...q.wrong, q.explanation, catalogue.sources.indexOf(q.source),
        q.difficulty, q.category, q.pack,
      ], q.fact)
      assert.equal(toCard(row).prompt, q.prompt, q.fact)
    }
  }
  assert.equal(remaining.size, 0, 'Missing source questions')
})

test('every question survives shuffling, scores exactly one of four choices and reveals the right citation', () => {
  for (const entry of questions) {
    const [card] = sample([toCard(rows.get(entry.prompt)!)], 1)
    assert.equal(card.options[card.correct], entry.answer, entry.fact)
    assert.deepEqual([...card.options].sort(), [entry.answer, ...entry.wrong].sort(), entry.fact)
    let wins = 0
    for (let choice = 0; choice < 4; choice++) {
      const game = new Solo(0, () => 0, [card])
      const state = game.state
      assert.equal(state.reference, undefined, entry.fact)
      assert.equal(state.correct, undefined, entry.fact)
      assert.equal(state.explanation, undefined, entry.fact)
      assert.equal(state.question?.source, 'naija', entry.fact)
      assert.equal(state.question?.category, ngCategories[entry.category], entry.fact)
      game.answer(choice)
      game.answer(card.correct)
      const right = card.options[choice] === entry.answer
      assert.equal(state.players[0].score, right ? 200 : 0, entry.fact)
      assert.equal(state.correct, card.correct, entry.fact)
      assert.equal(state.explanation, entry.explanation, entry.fact)
      assert.equal(state.reference, entry.source, entry.fact)
      if (right) wins++
      game.next()
      assert.equal(state.phase, 'finished', entry.fact)
    }
    assert.equal(wins, 1, entry.fact)
  }
})

test('every entry matches its own filters and is excluded by other categories and levels', () => {
  for (const q of questions) {
    const row = rows.get(q.prompt)!
    const selected = { ...ng, categories: [q.category], difficulties: [q.difficulty] }
    assert.ok(matches(row, selected), q.fact)
    assert.ok(matches(row, { ...ng, pack: q.pack }), q.fact)
    assert.ok(!matches(row, { ...ng, categories: [q.category === 'music' ? 'life' : 'music'] }), q.fact)
    assert.ok(!matches(row, { ...ng, difficulties: [q.difficulty === 'easy' ? 'hard' : 'easy'] }), q.fact)
    assert.equal(matches(row, { ...ng, pack: 'music' }), q.category === 'music', q.fact)
  }
})

test('both modes have playable packs and strict category and difficulty intersections', () => {
  const index = new Map(questions.map(q => [q.prompt, q]))
  for (const mode of ['solo', 'live'] as const) {
    for (const pack of Object.keys(ngPacks)) {
      const settings = { ...ng, pack }
      const cards = naijaCards(mode, settings)
      assert.ok(cards.length >= 5, mode + ' ' + pack)
      assert.ok(describeSettings(settings).includes(ngPacks[pack]))
      assert.equal(new Set(cards.map(q => q.prompt)).size, cards.length)
      for (const card of cards) {
        assert.equal(modeFor(card.prompt), mode)
        assert.ok(matches(rows.get(card.prompt)!, settings))
      }
    }
    for (const category of Object.keys(ngCategories)) {
      for (const difficulty of ['easy', 'medium', 'hard']) {
        const settings = { ...ng, categories: [category], difficulties: [difficulty] }
        const cards = naijaCards(mode, settings)
        const count = questions.filter(q => q.category === category && q.difficulty === difficulty && modeFor(q.prompt) === mode).length
        assert.equal(cards.length, Math.min(25, count))
        for (const card of cards) {
          assert.equal(modeFor(card.prompt), mode)
          assert.equal(index.get(card.prompt)?.category, category)
          assert.equal(index.get(card.prompt)?.difficulty, difficulty)
        }
      }
    }
    const history: string[] = []
    const cards = naijaCards(mode, { ...ng, pack: 'general' })
    const one = mixDeck(cards, [], 10, history)
    const two = mixDeck(cards, [], 10, history)
    assert.equal(new Set([...one, ...two].map(c => c.prompt)).size, 20)
  }
})

test('Naija rejects cross-edition filters and never opts into global fallback', () => {
  assert.equal(isFiltered(ng), true)
  for (const override of [
    { edition: 'zz' }, { edition: 'global', pack: 'general' }, { pack: 'constructor' },
    { categories: ['geography'] }, { tags: ['science:physics'] }, { pack: 'music', categories: ['books'] },
    { pack: ['general'] }, { pack: '' },
  ]) assert.equal(parseSettings({ ...ng, ...override }, true), undefined)
  assert.ok(parseSettings({ ...ng, categories: Object.keys(ngCategories) }, true))
  assert.equal(parseSettings({ ...ng, seconds: 0 }, true), undefined)
  assert.equal(parseSettings({ ...ng, seconds: 0 }, false)?.edition, 'ng')
  assert.equal(parseSettings({ ...ng, edition: 'global', categories: ['campus'] }, false), undefined)
})

test('no Naija prompt ships in the browser bundle', () => {
  const js = readdirSync('dist/assets').filter(f => f.endsWith('.js'))
  assert.ok(js.length)
  const bundle = js.map(file => readFileSync('dist/assets/' + file, 'utf8')).join('\n')
  for (const q of questions) assert.ok(!bundle.includes(q.prompt), q.fact)
})
