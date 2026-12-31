// Anonymous guests can share an address. Give each operation a separate budget
// so opening a new room never consumes a player's reconnect allowance.
type Operation = 'nearby' | 'feedback' | 'create' | 'connect' | 'challenge' | 'solo' | 'telemetry'
type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> }

export interface RequestLimits {
  ROOM_CREATION: Limiter
  SOLO_DECKS: Limiter
  PLAYER_REQUESTS: Limiter
}

export async function checkLimit(request: Request, env: RequestLimits, operation: Operation) {
  const limiter = operation === 'create' || operation === 'feedback' || operation === 'challenge' ? env.ROOM_CREATION
    : operation === 'solo' || operation === 'nearby' ? env.SOLO_DECKS : env.PLAYER_REQUESTS
  // Cloudflare sets this header. Requests without it share a fallback bucket.
  const client = request.headers.get('CF-Connecting-IP') || 'unknown'
  const { success } = await limiter.limit({ key: `quizbolt:${operation}:${client}` })
  if (success) return
  return new Response('Too many requests. Try again in a minute.', {
    status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' },
  })
}

export interface MessageWindow {
  until: number
  count: number
}

// Persist with the WebSocket attachment so hibernation doesn't reset the count.
export function takeMessage(connection: { window?: MessageWindow }, now: number) {
  if (!connection.window || now >= connection.window.until) {
    connection.window = { until: now + 10_000, count: 0 }
  }
  if (connection.window.count >= 30) return false
  connection.window.count++
  return true
}
