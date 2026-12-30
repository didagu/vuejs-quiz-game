import assert from 'node:assert/strict'
import test from 'node:test'
import { world } from '../server/world.ts'
import { flagDescription } from '../src/flags.ts'

test('every shipped flag has distinct alternative text that gives away no answer', () => {
  const descriptions = new Set<string>()
  for (const [code, country] of world) {
    const text = flagDescription(code)
    assert.notEqual(text, flagDescription('??'), country)
    assert.ok(!text.toLowerCase().includes(country.replace(/^the /, '').toLowerCase()), country)
    assert.ok(!descriptions.has(text), country)
    descriptions.add(text)
  }
})
