import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { Env } from './env'

const app = new Hono<{ Bindings: Env }>()

app.use('*', cors())
app.get('/health', (c) => c.json({ ok: true }))

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>
