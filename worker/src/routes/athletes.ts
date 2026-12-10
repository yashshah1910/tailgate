import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { CoinGecko } from '../coingecko'
import { requireSession, type AppEnv } from '../session'
import { QUOTE_TOKENS } from '../trades'

export const athletes = new Hono<AppEnv>()
athletes.use('*', requireSession)

athletes.get('/me', async (c) => {
  const row = await c.env.DB.prepare('SELECT wallet, sgt_mint, skr_name, show_amounts, in_seeker_league FROM athletes WHERE wallet = ?')
    .bind(c.var.wallet)
    .first<{ wallet: string; sgt_mint: string | null; skr_name: string | null; show_amounts: number; in_seeker_league: number }>()
  if (!row) throw new HTTPException(404, { message: 'Athlete not found.' })
  return c.json({
    wallet: row.wallet,
    sgtMint: row.sgt_mint,
    skrName: row.skr_name,
    verified: row.sgt_mint != null,
    showAmounts: row.show_amounts === 1,
    inSeekerLeague: row.in_seeker_league === 1,
  })
})

athletes.patch('/me', async (c) => {
  const { showAmounts, inSeekerLeague } = await c.req.json<{ showAmounts?: boolean; inSeekerLeague?: boolean }>()
  if (typeof showAmounts === 'boolean') {
    await c.env.DB.prepare('UPDATE athletes SET show_amounts = ? WHERE wallet = ?')
      .bind(showAmounts ? 1 : 0, c.var.wallet)
      .run()
  }
  if (typeof inSeekerLeague === 'boolean') {
    await c.env.DB.prepare('UPDATE athletes SET in_seeker_league = ? WHERE wallet = ?')
      .bind(inSeekerLeague ? 1 : 0, c.var.wallet)
      .run()
  }
  return c.json({ ok: true })
})

/**
 * An athlete card: lifetime PnL and holdings from CoinGecko.
 * Visible to yourself, to people who share a crew with you (including the public demo crew),
 * and, as percentages only, to anyone looking at a verified athlete in the Seeker League.
 */
athletes.get('/:wallet', async (c) => {
  const wallet = c.req.param('wallet')
  let percentagesOnly = false
  if (wallet !== c.var.wallet) {
    const shared = await c.env.DB.prepare(
      `SELECT 1 FROM crew_members m JOIN crews c ON c.id = m.crew_id
       WHERE m.wallet = ? AND (c.is_demo = 1 OR m.crew_id IN (SELECT crew_id FROM crew_members WHERE wallet = ?)) LIMIT 1`,
    )
      .bind(wallet, c.var.wallet)
      .first()
    if (!shared) {
      const seeker = await c.env.DB.prepare('SELECT 1 FROM athletes WHERE wallet = ? AND sgt_mint IS NOT NULL AND in_seeker_league = 1')
        .bind(wallet)
        .first()
      if (!seeker) throw new HTTPException(403, { message: 'You can only see athletes in your crews.' })
      percentagesOnly = true
    }
  }
  const athlete = await c.env.DB.prepare(
    `SELECT a.sgt_mint, a.skr_name, a.show_amounts, (SELECT label FROM crew_members WHERE wallet = ? AND label IS NOT NULL LIMIT 1) AS label
     FROM (SELECT ? AS wallet) w LEFT JOIN athletes a ON a.wallet = w.wallet`,
  )
    .bind(wallet, wallet)
    .first<{ sgt_mint: string | null; skr_name: string | null; show_amounts: number | null; label: string | null }>()

  const hideAmounts = percentagesOnly || (athlete?.show_amounts === 0 && wallet !== c.var.wallet)
  const cg = new CoinGecko(c.env)
  const [pnl, balances] = await Promise.all([cg.walletPnl(wallet), cg.walletBalances(wallet)])
  const p = pnl.data.attributes
  const b = balances.data.attributes
  const usd = (v: string | null) => (hideAmounts || v == null ? null : Number(v))

  // SOL and stablecoins are what people trade with, not calls. Rank the rest by total PnL
  // (realized plus paper) and keep the five best and three worst.
  const calls = p.token_stats
    // Airdrops and transfers in (nothing bought) are not calls the athlete made.
    .filter((t) => !QUOTE_TOKENS.has(t.address) && Number(t.total_buy_usd ?? 0) > 0)
    .map((t) => ({ t, total: Number(t.realized_pnl_usd ?? 0) + Number(t.unrealized_pnl_usd ?? 0) }))
    .sort((x, y) => y.total - x.total)
  const picked = calls.length > 8 ? [...calls.slice(0, 5), ...calls.slice(-3)] : calls
  const shown = b.balances.slice(0, 10)
  // Logos for the calls and holdings, in one request; the card still works without them.
  const images = new Map(
    (await cg.tokensMeta([...picked.map(({ t }) => t.address), ...shown.map((h) => h.address)]).catch(() => [])).map((m) => [
      m.address,
      m.imageUrl,
    ]),
  )

  return c.json({
    wallet,
    name: athlete?.skr_name ?? athlete?.label ?? null,
    verified: athlete?.sgt_mint != null,
    // A Seeker on the public board you don't share a crew with: you can follow them as a scout.
    scoutable: percentagesOnly,
    realizedPnlUsd: usd(p.total_realized_pnl_usd),
    unrealizedPnlUsd: usd(p.total_unrealized_pnl_usd),
    tokensTraded: p.total_tokens,
    topTokens: picked.map(({ t, total }) => ({
      address: t.address,
      symbol: t.symbol,
      name: t.name,
      imageUrl: images.get(t.address) ?? null,
      realizedPnlUsd: usd(t.realized_pnl_usd),
      unrealizedPnlUsd: usd(t.unrealized_pnl_usd),
      boughtUsd: usd(t.total_buy_usd),
      // A percentage is fine to show even when dollar amounts are hidden.
      returnPct: Number(t.total_buy_usd) > 0 ? (total / Number(t.total_buy_usd)) * 100 : null,
    })),
    holdingsUsd: usd(b.total_value_usd),
    holdings: shown.map((h) => ({
      address: h.address,
      symbol: h.symbol,
      name: h.name,
      imageUrl: images.get(h.address) ?? null,
      valueUsd: usd(h.value_usd),
      change24hPct: h.h24_price_change_percentage != null ? Number(h.h24_price_change_percentage) : null,
    })),
  })
})
