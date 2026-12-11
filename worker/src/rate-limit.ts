import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from './session'

/**
 * Throttles by signed-in wallet (falling back to the caller's IP) using a Workers rate-limit
 * binding. Without the binding (tests, some local runs) requests pass through.
 */
export function rateLimit(binding: 'API_LIMITER' | 'AUTH_LIMITER' | 'RPC_LIMITER') {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[binding]
    if (limiter) {
      const key = c.get('wallet') ?? c.req.header('cf-connecting-ip') ?? 'unknown'
      const { success } = await limiter.limit({ key })
      if (!success) throw new HTTPException(429, { message: 'Too many requests. Wait a minute and try again.' })
    }
    await next()
  })
}
