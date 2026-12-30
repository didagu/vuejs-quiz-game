import assert from 'node:assert/strict'
import test from 'node:test'
import { catalogue } from '../server/catalogue.ts'
import { curatedCards } from '../server/curated.ts'
import { pools } from '../server/naija.ts'
import { cardKey, mixDeck, promptKey } from '../shared/sample.ts'
import { curatedPacks, defaultSettings, parseSettings } from '../shared/settings.ts'

test('Originals have distinct prompts, IDs and choices across both modes and the Naija catalogue', () => {
  const ids = new Set<string>()
  const prompts = new Set([...pools.solo, ...pools.live].map(row => promptKey(row[0])))
  for (const pack of Object.keys(curatedPacks)) {
    for (const mode of ['solo', 'live'] as const) {
      const live = mode === 'live'
      const settings = parseSettings({ ...defaultSettings(live), edition: 'curated', pack }, live)!
      const cards = curatedCards(mode, settings)
      assert.ok(cards.length >= (pack === 'family' ? 20 : 10))
      for (const card of cards) {
        const context = pack + ' ' + card.prompt
        assert.match(card.questionId!, /^original-[a-z]+-[a-z0-9]+$/)
        assert.ok(!ids.has(cardKey(card)), context)
        ids.add(cardKey(card))
        assert.ok(Number.isInteger(card.revision) && card.revision! > 0, context)
        assert.ok(!prompts.has(promptKey(card.prompt)), context)
        prompts.add(promptKey(card.prompt))
        assert.equal(card.category, curatedPacks[pack])
        assert.equal(new Set(card.options.map(promptKey)).size, 4, context)
        assert.equal(card.correct, 0)
        for (const text of [card.prompt, card.explanation, ...card.options]) {
          assert.ok(text && text.trim() === text && text.length < 230, context)
        }
      }
      const recent: string[] = []
      const first = catalogue(mode, settings, recent)
      assert.equal(first.total, cards.length)
      assert.equal(first.fresh, cards.length)
      const dealt = mixDeck(first.cards, [], 10, recent)
      assert.equal(dealt.length, 10)
      for (const card of dealt) {
        const original = cards.find(item => cardKey(item) === cardKey(card))!
        assert.equal(card.options[card.correct], original.options[0])
      }
      const again = catalogue(mode, settings, recent)
      assert.equal(again.fresh, cards.length - 10)
      assert.equal(mixDeck(again.cards, [], 10, recent).length, 10)
    }
  }
  assert.ok(ids.size >= 240)
})
