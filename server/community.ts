import { ngCategories } from '../shared/settings.ts'
import { promptKey } from '../shared/sample.ts'
import { pools } from './naija.ts'

type RecordInput = Record<string, unknown>
function text(value: unknown, min: number, max: number) {
  if (typeof value !== 'string') return
  const clean = value.trim().replace(/\s+/g, ' ')
  if (clean.length >= min && clean.length <= max && !/[\u0000-\u001f\u007f]/.test(clean)) return clean
}

export function submission(input: RecordInput) {
  const prompt = text(input.prompt, 12, 220)
  const answer = text(input.answer, 1, 100)
  const explanation = text(input.explanation, 10, 400)
  const category = text(input.category, 1, 32)
  const difficulty = text(input.difficulty, 1, 10)
  const reference = text(input.reference, 8, 400)
  if (input.kind !== 'submission' || input.consent !== true || !prompt || !promptKey(prompt) || !answer ||
      !explanation || !category || !Object.hasOwn(ngCategories,category) ||
      !difficulty || !['easy','medium','hard'].includes(difficulty) || !reference ||
      !Array.isArray(input.wrong) || input.wrong.length !== 3) return
  const wrong = input.wrong.map(w => text(w, 1, 100) ?? '')
  const options = [answer, ...wrong].map(promptKey)
  if (options.includes('') || new Set(options).size !== 4) return
  try {
    const url = new URL(reference)
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return
  } catch { return }
  return { kind: 'submission', prompt, answer, wrong, explanation, category, difficulty, reference, consent: true } as const
}

function report(input: RecordInput) {
  const prompt = text(input.prompt, 1, 500)
  const answer = text(input.answer, 1, 300)
  const note = input.note === undefined ? '' : text(input.note, 0, 400)
  const {questionId, revision, reason} = input
  if (input.kind !== 'report' || typeof questionId !== 'string' || !/^[a-z0-9:_-]{1,64}$/i.test(questionId) ||
    typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
    typeof reason !== 'string' || !['incorrect','unclear','outdated','other'].includes(reason) ||
    !prompt || !answer || note === undefined) return
  return {kind: 'report', questionId, revision, reason, prompt, answer, note} as const
}

interface Queue {
  prepare(sql: string): { bind(...values:string[]): { run(): Promise<{meta:{changes:number}}> } }
}

// Streamed requests may not include Content-Length. Apply the same byte limit
// to the actual body whether a client supplies a length or not.
async function readFeedback(request: Request) {
  const max = 8192
  if (Number(request.headers.get('content-length')) > max) return
  const reader = request.body?.getReader()
  if (!reader) return
  const data = new Uint8Array(max)
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      void reader.cancel().catch(() => {})
      return
    }
    data.set(value, size)
    size += value.byteLength
  }
  return JSON.parse(new TextDecoder().decode(data.subarray(0, size))) as RecordInput | null
}

export async function receiveFeedback(request: Request, db: Queue) {
  const fail = (status: number) => new Response(null, {status})
  if (request.method !== 'POST') return fail(405)
  if (request.headers.get('origin') !== new URL(request.url).origin) return fail(403)
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(415)
  const input = await readFeedback(request).catch(() => null)
  if (!input || typeof input !== 'object') return fail(400)
  const entry = input.kind === 'report' ? report(input) : submission(input)
  if (!entry) return fail(400)
  const id = crypto.randomUUID()
  const key = entry.kind === 'submission' ? 'submit:' + promptKey(entry.prompt)
    : [entry.kind,entry.questionId,entry.revision,entry.reason].join(':')
  if (entry.kind === 'submission') {
    const matches = (row: typeof pools.live[number]) => 'submit:' + promptKey(String(row[0])) === key
    if (pools.live.some(matches) || pools.solo.some(matches)) return fail(409)
  }
  try {
    const result = await db.prepare('INSERT OR IGNORE INTO feedback(id,kind,payload,dedupe) VALUES(?,?,?,?)')
      .bind(id,entry.kind,JSON.stringify(entry),key).run()
    return result.meta.changes ? Response.json({id}, {status:201}) : fail(409)
  } catch { return fail(503) }
}
