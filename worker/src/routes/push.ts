import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { requireSession, type AppEnv } from '../session'

export const push = new Hono<AppEnv>()
push.use('*', requireSession)

push.post('/', async (c) => {
  const { token } = await c.req.json<{ token?: string }>()
  if (!token || !/^(Expo|Exponent)PushToken\[.+\]$/.test(token)) throw new HTTPException(400, { message: 'Not an Expo push token.' })
  await c.env.DB.prepare(
    'INSERT INTO push_tokens (token, wallet, updated_at) VALUES (?, ?, ?) ON CONFLICT (token) DO UPDATE SET wallet = excluded.wallet, updated_at = excluded.updated_at',
  )
    .bind(token, c.var.wallet, Date.now())
    .run()
  return c.json({ ok: true })
})
