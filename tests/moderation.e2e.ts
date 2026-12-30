// Run with npx tsx tests/moderation.e2e.ts. Everything uses temporary local D1.
// Do not log raw CLI output. Only synthetic entries are expected in this test.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unstable_dev } from 'wrangler'

const persistTo = mkdtempSync(join(tmpdir(), 'quizbolt-moderation-'))
const env = { ...process.env, QUIZBOLT_LOCAL_D1: persistTo, WRANGLER_SEND_METRICS: 'false' }
function cli(...args: string[]) {
  return execFileSync('node_modules/.bin/tsx', ['scripts/community.ts', ...args], { env, encoding: 'utf8', stdio: 'pipe' })
}
const catalogue = () => readFileSync('content/community.json', 'utf8')
const before = catalogue()
try {
  execFileSync('node_modules/.bin/wrangler', [
    'd1', 'migrations', 'apply', 'quizbolt-community', '--local', '--persist-to', persistTo, '--force',
  ], { env, stdio: 'pipe' })
  const start = () => unstable_dev('server/index.ts', {
    local: true, port: 0, persist: true, persistTo, vars: { TRIVIA_URL: 'off' },
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true }, logLevel: 'error',
  })
  let worker = await start()
  async function send(entry: object, status = 201) {
    const origin = 'http://' + worker.address + ':' + worker.port
    const res = await fetch(origin + '/api/community', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
    })
    assert.equal(res.status, status)
    if (status !== 201) return ''
    const { id } = await res.json() as { id: string }
    assert.match(id, /^[a-f0-9-]{36}$/)
    return id
  }
  const publicFields = {
    prompt: 'Which letter begins this synthetic test sequence A, B, C?', answer: 'A', wrong: ['B','C','D'],
    category: 'life', difficulty: 'easy', reference: 'https://example.org/test',
    explanation: 'The first letter shown in the sequence is A.',
  }
  const suggestion = { ...publicFields, kind: 'submission', consent: true }
  let accepted: string, rejected: string, report: string
  try {
    accepted = await send(suggestion)
    await send(suggestion, 409)
    rejected = await send({ ...suggestion, prompt: 'Which letter begins the synthetic sequence A, D, F?' })
    report = await send({ kind: 'report', prompt: 'Synthetic question?', answer: 'Test',
      reason: 'other', questionId: 'q-test', revision: 1, note: 'synthetic-note' })
  } finally { await worker.stop() }

  assert.equal(JSON.parse(cli('list')).length, 3)
  assert.deepEqual(JSON.parse(cli('preview')), [])
  assert.equal(JSON.parse(cli('show', report)).payload.note, 'synthetic-note')
  assert.throws(() => cli('approve', report), /transition not allowed/)
  cli('approve', accepted)
  cli('reject', rejected)
  cli('resolve', report)
  assert.deepEqual(JSON.parse(cli('list')), [])
  const first = JSON.parse(cli('preview'))
  assert.deepEqual(first, [{ ...publicFields, revision: 2 }])
  cli('withdraw', accepted)
  assert.deepEqual(JSON.parse(cli('preview')), [])
  worker = await start()
  let replacement: string
  const explanation = 'The first visible character in this sequence is A.'
  try {
    replacement = await send({ ...suggestion, explanation })
  } finally { await worker.stop() }
  cli('approve', replacement)
  const second = JSON.parse(cli('preview'))
  assert(second[0].revision > first[0].revision)
  assert.deepEqual(second, [{ ...publicFields, explanation, revision: second[0].revision }])
  assert.deepEqual(JSON.parse(cli('preview')), second)
  assert.throws(() => cli('export'), /Only export reviewed production entries/)
  assert.equal(catalogue(), before)
  console.log(JSON.stringify({ localD1: true, approved: 2, rejected: 1, resolved: 1, withdrawn: 1, exportWrites: 0 }))
} finally {
  rmSync(persistTo, { recursive: true, force: true })
}
