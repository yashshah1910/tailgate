import type { TrendingToken } from './coingecko'
import type { Env } from './env'

/** How long a token Pulse listed stays openable after it leaves the live trending list. */
export const TRENDING_GRACE_MS = 24 * 3600 * 1000

/** Notes the tokens Pulse is about to show, so their sheets keep opening for a day. */
export async function rememberTrending(env: Env, tokens: TrendingToken[], now = Date.now()) {
  if (!tokens.length) return
  await env.DB.batch(
    tokens.map((t) =>
      env.DB.prepare(
        'INSERT INTO trending_seen (address, seen_at) VALUES (?, ?) ON CONFLICT(address) DO UPDATE SET seen_at = excluded.seen_at',
      ).bind(t.address, now),
    ),
  )
}

/** Whether Pulse listed this token as trending in the last day. */
export async function trendedRecently(env: Env, mint: string, now = Date.now()) {
  const row = await env.DB.prepare('SELECT 1 FROM trending_seen WHERE address = ? AND seen_at > ?')
    .bind(mint, now - TRENDING_GRACE_MS)
    .first()
  return row != null
}
