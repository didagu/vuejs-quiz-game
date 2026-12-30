import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { receiveFeedback, submission } from '../server/community.ts'
import { pools, toCard } from '../server/naija.ts'
import published from '../content/community.json' with {type:'json'}
import { identify, promptKey } from '../shared/sample.ts'

const origin = 'https://quizbolt.example'
const contribution = {
  kind: 'submission', prompt: 'What is the missing digit in the pattern 2, 4, 6, _?',
  answer: '8', wrong: ['9','11','15'], explanation: 'The numbers increase by two.',
  category: 'life', difficulty: 'easy', reference: 'https://example.org/sequence', consent: true,
}
const report = {
  kind:'report', questionId:'q-example', revision:1, reason:'unclear', prompt:'The question?', answer:'The answer',
}

test('write-only feedback queue deduplicates entries, strips player fields and tracks review actions', async t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(readFileSync('migrations/0001_community.sql','utf8'))
  const binding = {
    prepare: (sql: string) => ({ bind: (...args:string[]) => ({
      run: () => ({ meta: db.prepare(sql).run(...args) }),
    }) }),
  } as unknown as Parameters<typeof receiveFeedback>[1]
  const send = (data: unknown, from=origin) => {
    const body = JSON.stringify(data)
    return receiveFeedback(new Request(origin+'/api/community', {
      method:'POST',body,headers:{origin:from,'content-length':String(Buffer.byteLength(body)),'content-type':'application/json'},
    }),binding)
  }
  assert.equal((await receiveFeedback(new Request(origin+'/api/community'),binding)).status,405)
  assert.equal((await send(report,'https://example.org')).status,403)
  for (const patch of [{consent:false},{wrong:['8','9','1']},{category:'invalid'},{prompt:pools.live[0][0]},
    {reference:'not a link'},{explanation:'short'}]) {
    const response = await send({...contribution,...patch})
    assert.equal(response.status,patch.prompt?409:400)
  }
  assert.equal((await send({...report,reason:'bad'})).status,400)
  assert.equal((await send({...report,revision:0})).status,400)
  assert.equal((await send({...report,token:'private',name:'secret'})).status,201)
  const withoutLength = (body: string) => receiveFeedback(new Request(origin + '/api/community', {
    method: 'POST', body, headers: { origin, 'content-type': 'application/json' },
  }), binding)
  assert.equal((await withoutLength(JSON.stringify(report))).status, 409)
  assert.equal((await withoutLength(JSON.stringify({ ...report, extra: 'é'.repeat(4200) }))).status, 400)
  assert.equal((await send(report)).status,409)
  assert.equal((await send({...report,revision:2})).status,201)
  assert.equal((await send(contribution)).status,201)
  assert.equal((await send({...contribution,prompt:contribution.prompt.toUpperCase()})).status,409)
  const rows = db.prepare('SELECT * FROM feedback').all()
  assert.equal(rows.length,3)
  assert(!JSON.stringify(rows).includes('private'))
  assert(rows.every(row=>row.state==='pending'))
  db.exec("UPDATE feedback SET state='approved' WHERE kind='submission'")
  db.exec("UPDATE feedback SET state='withdrawn' WHERE kind='submission'")
  assert.deepEqual(db.prepare('SELECT decision FROM review_events ORDER BY id').all().map(row=>row.decision),['approved','withdrawn'])
})

test('only well-formed reviewed questions enter the published supplement', () => {
  const seen = new Set([...pools.solo,...pools.live].map(row=>promptKey(row[0])))
  for (const entry of published as Record<string,unknown>[]) {
    const item = submission({...entry,kind:'submission',consent:true})
    assert(item)
    assert(typeof entry.revision === 'number' && Number.isSafeInteger(entry.revision) && entry.revision >= 2)
    assert(!seen.has(promptKey(item.prompt)))
    seen.add(promptKey(item.prompt))
  }
})

test('same-prompt replacements keep a stable question ID and carry their new approval revision', () => {
  const row = pools.solo[0]
  const first = identify(toCard(row))
  const updated: [...typeof row] = [...row]
  updated[10] = 42
  const replacement = identify(toCard(updated))
  assert.equal(first.questionId, replacement.questionId)
  assert.equal(first.revision, 1)
  assert.equal(replacement.revision, 42)
})
