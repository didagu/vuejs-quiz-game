import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultSettings, parseSettings, topics } from '../shared/settings.ts'

test('settings reject invalid timers, counts, repeated selections and unknown filter keys', () => {
  const base = defaultSettings(true)
  assert.deepEqual(parseSettings(base, true), base)
  assert.equal(parseSettings(defaultSettings(false), true), undefined)
  assert.deepEqual(parseSettings(defaultSettings(false), false), defaultSettings(false))
  for (const invalid of [
    { count: 100 }, { count: '5' }, { seconds: -1 }, { seconds: 5 }, { tags: Object.keys(topics).slice(0, 4) },
    { tags: ['__proto__'] }, { categories: ['toString'] }, { categories: ['science', 'science'] },
    { difficulties: 'easy' }, { difficulties: ['legendary'] }, { tags: [false] },
  ]) assert.equal(parseSettings({ ...base, ...invalid }, false), undefined)
})
