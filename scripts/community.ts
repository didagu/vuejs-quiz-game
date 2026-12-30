// Offline moderator tool. D1 access is supplied by the operator's Wrangler login.
// Public clients only ever see the write-only feedback endpoint.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { submission } from '../server/community.ts'
import { pools } from '../server/naija.ts'
import { promptKey } from '../shared/sample.ts'

const [action, id] = process.argv.slice(2).filter(arg => arg !== '--remote')
const scope = process.argv.includes('--remote') ? '--remote' : '--local'
const localDirectory = scope === '--local' && process.env.QUIZBOLT_LOCAL_D1
type Row = { id: string; kind: string; state: string; payload: string; revision: number }
function query(sql: string): Row[] {
  const output = execFileSync('node_modules/.bin/wrangler', [
    'd1', 'execute', 'quizbolt-community', scope, ...(localDirectory ? ['--persist-to', localDirectory] : []),
    '--json', '--command', sql,
  ], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
  const [result] = JSON.parse(output)
  if (!result.success) throw new Error('D1 operation failed')
  return result.results
}

const transitions = {
  approve: ['submission', 'pending', 'approved'],
  reject: ['submission', 'pending', 'rejected'],
  withdraw: ['submission', 'approved', 'withdrawn'],
  resolve: ['report', 'pending', 'resolved'],
} as const
if (action === 'list') {
  console.log(JSON.stringify(query("SELECT id,kind,created,json_extract(payload,'$.prompt') AS prompt FROM feedback WHERE state='pending' ORDER BY created LIMIT 100"), null, 2))
} else if (action === 'export' || action === 'preview') {
  if (action === 'export' && scope !== '--remote') throw new Error('Only export reviewed production entries. Use --remote.')
  // Reserve revision 1 for legacy cards. A later approval of the same
  // prompt has a new immutable decision ID, even after a withdrawal.
  const approved = query(`SELECT f.id, f.payload, MAX(e.id) + 1 AS revision
    FROM feedback f LEFT JOIN review_events e ON e.item=f.id AND e.decision='approved'
    WHERE f.state='approved' AND f.kind='submission'
    GROUP BY f.id ORDER BY f.created, f.id`)
  const seen = new Set([...pools.solo,...pools.live].map(row => promptKey(row[0])))
  const records = approved.map(row => {
    const item = submission(JSON.parse(row.payload))
    if (!Number.isSafeInteger(row.revision) || row.revision < 2) throw new Error('Missing approval event for ' + row.id)
    if (!item || seen.has(promptKey(item.prompt))) throw new Error('Check invalid or duplicate entry ' + row.id)
    seen.add(promptKey(item.prompt))
    const { prompt, answer, wrong, explanation, reference, category, difficulty } = item
    return { prompt, answer, wrong, explanation, reference, category, difficulty, revision: row.revision }
  })
  if (action === 'preview') console.log(JSON.stringify(records, null, 2))
  else {
    writeFileSync('content/community.json', JSON.stringify(records, null, 2) + '\n')
    console.log(records.length + ' reviewed entries exported. Inspect the diff and release through a pull request.')
  }
} else if (id && /^[a-f0-9-]{36}$/.test(id)) {
  if (action === 'show') {
    const [row] = query("SELECT * FROM feedback WHERE id='" + id + "'")
    if (!row) throw new Error('Unknown entry')
    console.log(JSON.stringify({ ...row, payload: JSON.parse(row.payload) }, null, 2))
  } else if (Object.hasOwn(transitions,action)) {
    const [kind,before,after] = transitions[action as keyof typeof transitions]
    const rows = query(`UPDATE feedback SET state='${after}',changed=CURRENT_TIMESTAMP WHERE id='${id}' AND kind='${kind}' AND state='${before}' RETURNING id,state`)
    if (rows.length !== 1) throw new Error('Entry missing or transition not allowed')
    console.log(rows[0].id, rows[0].state)
  } else throw new Error('Unknown action')
} else throw new Error('Use list, show ID, approve ID, reject ID, resolve ID, withdraw ID, preview or export. Add --remote for production.')
