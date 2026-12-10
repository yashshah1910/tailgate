import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import type { Env } from './env'

export type AppEnv = { Bindings: Env; Variables: { wallet: string } }

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000

export async function sha256Hex(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Creates a session and returns the bearer token. Only its hash is stored. */
export async function createSession(db: D1Database, wallet: string, now = Date.now()) {
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
  await db
    .prepare('INSERT INTO sessions (token_hash, wallet, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), wallet, now + SESSION_TTL_MS)
    .run()
  return token
}

/** Requires `Authorization: Bearer <token>` and sets `wallet`. */
export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) throw new HTTPException(401, { message: 'Sign in first.' })
  const row = await c.env.DB.prepare('SELECT wallet FROM sessions WHERE token_hash = ? AND expires_at > ?')
    .bind(await sha256Hex(token), Date.now())
    .first<{ wallet: string }>()
  if (!row) throw new HTTPException(401, { message: 'Session expired. Sign in again.' })
  c.set('wallet', row.wallet)
  const limiter = c.env.API_LIMITER
  if (limiter && !(await limiter.limit({ key: row.wallet })).success)
    throw new HTTPException(429, { message: 'Too many requests. Wait a minute and try again.' })
  await next()
})
