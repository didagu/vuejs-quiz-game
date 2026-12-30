import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogue } from '../server/catalogue.ts'
import { pools } from '../server/naija.ts'
import { cardKey, identify, mixDeck, promptId, sample } from '../shared/sample.ts'
import { defaultSettings, parseSettings, type QuizSettings } from '../shared/settings.ts'

for (const mode of ['solo', 'live'] as const) {
  const defaults = defaultSettings(mode === 'live')
  for (const [edition, pack, count] of [
    ['ng', 'diaspora', 10], ['ng', 'general', 20], ['geo', 'nigeria', 10],
    ['geo', 'world', 20], ['geo', 'flags', 20],
  ] as const) {
    test(mode + ' draws three independent ' + pack + ' decks without repeats', () => {
      const settings: QuizSettings = { ...defaults, edition, pack, count }
      const recent: string[] = []
      for (let i = 0; i < 3; i++) {
        const { fresh, total, cards } = catalogue(mode, settings, recent)
        assert.ok(fresh >= count)
        if (pack !== 'world') assert.equal(fresh, total - i * count)
        const before = new Set(recent)
        const deck = mixDeck(cards, [], count, recent)
        assert.equal(deck.length, count)
        assert.ok(deck.every(card => card.questionId && card.revision && !before.has(card.questionId)))
        if (pack === 'world') {
          assert.equal(new Set(deck.map(card => card.explanation)).size, count)
          assert.equal(new Set(deck.map(card => card.category)).size, 3)
        }
      }
      assert.equal(new Set(recent).size, count * 3)
    })
  }

  test(mode + ' can shorten or replay after exhausting Japa', () => {
    const settings: QuizSettings = { ...defaults, edition: 'ng', pack: 'diaspora', count: 20 }
    const recent: string[] = []
    const total = catalogue(mode, settings, recent).total
    while (recent.length < total) {
      const { cards, fresh } = catalogue(mode, settings, recent)
      assert.equal(fresh, total - recent.length)
      const deck = mixDeck(cards, [], 20, recent, true)
      assert.equal(deck.length, Math.min(20, fresh))
    }
    const { cards, fresh } = catalogue(mode, settings, recent)
    assert.equal(fresh, 0)
    assert.equal(mixDeck(cards, [], 20, recent, true).length, 0)
    const oldest = new Set(recent.slice(0, 20))
    assert.deepEqual(new Set(mixDeck(cards, [], 20, recent).map(cardKey)), oldest)
  })
}

test('catalogue IDs are unique and stable across answer shuffles', () => {
  const all = [...pools.solo, ...pools.live]
  assert.equal(new Set(all.map(row => promptId(row[0]))).size, all.length)
  const settings: QuizSettings = { ...defaultSettings(false), edition: 'ng' }
  const card = identify(catalogue('solo', settings, []).cards[0])
  const [shuffled] = sample([{ ...card, revision: 3 }], 1)
  assert.equal(shuffled.questionId, card.questionId)
  assert.equal(shuffled.revision, 3)
})

test('presets validate freshness and edition-specific settings', () => {
  const settings = { ...defaultSettings(false), edition: 'curated', pack: 'family', freshOnly: true }
  assert.deepEqual(parseSettings(settings, false), settings)
  assert.equal(parseSettings(settings, true), undefined)
  for (const invalid of [{ freshOnly: 1 }, { difficulties: ['easy'] }, { pack: 'constructor' }, { categories: ['music'] }]) {
    assert.equal(parseSettings({ ...settings, ...invalid }, false), undefined)
  }
})
