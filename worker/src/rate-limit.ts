import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from './session'

/**
 * Throttles by signed-in wallet (falling back to the caller's IP) using a Workers rate-limit
 * binding, or by IP alone with `by: 'ip'` where wallets are free to make. Without the binding
 * (tests, some local runs) requests pass through.
 */
export function rateLimit(
  binding: 'API_LIMITER' | 'AUTH_LIMITER' | 'PAGE_LIMITER' | 'RPC_LIMITER' | 'RPC_IP_LIMITER' | 'SCOUT_IP_LIMITER',
  { by = 'wallet' }: { by?: 'wallet' | 'ip' } = {},
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[binding]
    if (limiter) {
      const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
      const key = by === 'ip' ? ip : (c.get('wallet') ?? ip)
      const { success } = await limiter.limit({ key })
      if (!success) throw new HTTPException(429, { message: 'Too many requests. Wait a minute and try again.' })
    }
    await next()
  })
}
