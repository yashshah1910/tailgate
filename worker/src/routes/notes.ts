import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { isOffensive } from '../moderation'
import { requireSession, type AppEnv } from '../session'

export const notes = new Hono<AppEnv>()
notes.use('*', requireSession)

/** Long enough for a reason, short enough to read on a ticket. */
export const MAX_NOTE = 140

/** Says why you made a move: only on your own trade. An empty note takes it down. */
notes.put('/:tradeId', async (c) => {
  const tradeId = c.req.param('tradeId')
  const trade = await c.env.DB.prepare('SELECT wallet FROM trades WHERE id = ?').bind(tradeId).first<{ wallet: string }>()
  // One answer for a trade that isn't yours and one Tailgate doesn't hold, so neither is confirmed.
  if (!trade || trade.wallet !== c.var.wallet) throw new HTTPException(403, { message: 'You can only explain your own trades.' })
  const { note } = await c.req.json<{ note?: string }>()
  const clean = (note ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length > MAX_NOTE) throw new HTTPException(400, { message: `Keep it to ${MAX_NOTE} characters.` })
  if (isOffensive(clean)) throw new HTTPException(400, { message: 'That note has a slur in it. Say it another way.' })
  if (!clean) {
    await c.env.DB.prepare('DELETE FROM trade_notes WHERE trade_id = ?').bind(tradeId).run()
    return c.json({ note: null })
  }
  await c.env.DB.prepare(
    `INSERT INTO trade_notes (trade_id, wallet, note, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(trade_id) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
  )
    .bind(tradeId, c.var.wallet, clean, Date.now())
    .run()
  return c.json({ note: clean })
})
