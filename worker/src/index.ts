import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'
import { CoinGeckoError } from './coingecko'
import type { Env } from './env'
import { athletes } from './routes/athletes'
import { auth } from './routes/auth'
import { crews } from './routes/crews'
import { invite } from './routes/invite'
import { kudos } from './routes/kudos'
import { notes } from './routes/notes'
import { league } from './routes/league'
import { tails } from './routes/tails'
import { push } from './routes/push'
import { rpc } from './routes/rpc'
import { runScheduledSync } from './push'
import { token } from './routes/token'
import type { AppEnv } from './session'

const app = new Hono<AppEnv>()

app.use('*', cors())
app.get('/health', (c) => c.json({ ok: true }))
app.route('/auth', auth)
app.route('/athletes', athletes)
app.route('/crews', crews)
app.route('/i', invite)
app.route('/kudos', kudos)
app.route('/league', league)
app.route('/notes', notes)
app.route('/push', push)
app.route('/rpc', rpc)
app.route('/tails', tails)
app.route('/token', token)

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  if (err instanceof CoinGeckoError) {
    console.error(err.message)
    return c.json({ error: 'Market data is unavailable right now.' }, 502)
  }
  console.error(err)
  return c.json({ error: "Tailgate's server couldn't answer just now. Try again in a minute." }, 500)
})

export default {
  fetch: app.fetch,
  scheduled(_event, env, ctx) {
    ctx.waitUntil(runScheduledSync(env).catch((err) => console.error('cron failed', String(err))))
  },
} satisfies ExportedHandler<Env>
