import { DurableObject } from 'cloudflare:workers'
import { isCell, nearby, type Cell, type Listing } from '../shared/nearby.ts'

export interface NearbyEnv {
  NEARBY: DurableObjectNamespace<NearbyDirectory>
}

export class NearbyDirectory extends DurableObject<unknown> {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env)
    const sql = ctx.storage.sql
    sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, host TEXT, lat INTEGER, lon INTEGER, expires INTEGER)')
    sql.exec('CREATE INDEX IF NOT EXISTS latitude ON rooms(lat)')
    sql.exec('CREATE INDEX IF NOT EXISTS expiry ON rooms(expires)')
  }

  async update(code: string, listing: { cell: Cell; host: string } | null): Promise<void> {
    const storage = this.ctx.storage
    if (!listing) {
      storage.sql.exec('DELETE FROM rooms WHERE code = ?', code)
      return
    }
    const { cell, host } = listing
    const expires = Date.now() + 90000
    storage.sql.exec('INSERT OR REPLACE INTO rooms VALUES (?, ?, ?, ?, ?)', code, host, cell.lat, cell.lon, expires)
    if (await storage.getAlarm() === null) await storage.setAlarm(expires)
  }

  async alarm() {
    const storage = this.ctx.storage
    storage.sql.exec('DELETE FROM rooms WHERE expires <= ?', Date.now())
    const { next } = storage.sql.exec<{ next: number | null }>('SELECT MIN(expires) AS next FROM rooms').one()
    if (next !== null) await storage.setAlarm(next)
  }

  async search(cell: Cell): Promise<Listing[]> {
    // Two latitude steps alone exceed 200 metres, even at the poles.
    const rows = this.ctx.storage.sql.exec<Cell & Listing>(
      'SELECT lat, lon, code, host FROM rooms WHERE lat BETWEEN ? AND ? AND expires > ?',
      cell.lat - 1, cell.lat + 1, Date.now(),
    )
    const matches: Listing[] = []
    for (const row of rows) {
      if (nearby(cell, row)) matches.push({ code: row.code, host: row.host })
    }
    return matches
  }
}

export async function searchNearby(request: Request, env: NearbyEnv) {
  const headers = { 'Cache-Control': 'no-store' }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } })
  const origin = request.headers.get('Origin')
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403, headers })
  const length = Number(request.headers.get('Content-Length'))
  const cell: unknown = length > 0 && length <= 128 ? await request.json().catch(() => null) : null
  if (!isCell(cell)) return new Response('Invalid cell', { status: 400, headers })
  return Response.json(await env.NEARBY.getByName('directory').search(cell), { headers })
}
