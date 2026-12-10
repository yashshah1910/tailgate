import { SUGGESTED_FOR_MS } from '../scout-ideas'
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
    // Off the public board, every crew's scout row of you goes quiet (see liveRow): your trades
    // stop reaching them, and nothing visible to them changes in a way that points at you.
  }
  return c.json({ ok: true })
})

/**
 * An athlete card: lifetime PnL and holdings from CoinGecko.
 * Visible to yourself, to people who share a crew with you (including the public demo crew),
 * as percentages only to anyone looking at a verified athlete in the Seeker League, and to anyone
 * for a wallet on today's suggested scouts.
 */
athletes.get('/:wallet', async (c) => {
  const wallet = c.req.param('wallet')
  let percentagesOnly = false
  let scoutable = false
  /** The crew's nickname, for a quiet scout row (a private athlete; see liveRow). */
  let quietAs: string | null | undefined
  if (wallet !== c.var.wallet) {
    // Crewmates: both in the same crew as real members (a scout row is watching, not joining), or
    // anyone in the public demo crew.
    const shared = await c.env.DB.prepare(
      `SELECT 1 FROM crew_members m JOIN crews c ON c.id = m.crew_id
       WHERE m.wallet = ? AND (c.is_demo = 1 OR (m.scouted_by IS NULL
         AND m.crew_id IN (SELECT crew_id FROM crew_members WHERE wallet = ? AND scouted_by IS NULL))) LIMIT 1`,
    )
      .bind(wallet, c.var.wallet)
      .first()
    if (!shared) {
      const [scouted, seeker, isAthlete] = await Promise.all([
        c.env.DB.prepare(
          `SELECT m.label FROM crew_members m WHERE m.wallet = ? AND m.scouted_by IS NOT NULL
           AND m.crew_id IN (SELECT crew_id FROM crew_members WHERE wallet = ? AND scouted_by IS NULL) LIMIT 1`,
        )
          .bind(wallet, c.var.wallet)
          .first(),
        c.env.DB.prepare('SELECT 1 FROM athletes WHERE wallet = ? AND sgt_mint IS NOT NULL AND in_seeker_league = 1').bind(wallet).first(),
        c.env.DB.prepare('SELECT 1 FROM athletes WHERE wallet = ?').bind(wallet).first(),
      ])
      // A wallet on today's suggested list can be looked at before you scout it. The list never
      // holds a Tailgate athlete, so a card opening here says nothing about who uses Tailgate.
      const idea =
        !scouted && !seeker && !isAthlete
          ? !!(await c.env.DB.prepare('SELECT 1 FROM suggested_wallets WHERE wallet = ? AND seen_at > ?')
              .bind(wallet, Date.now() - SUGGESTED_FOR_MS)
              .first())
          : false
      if (!scouted && !seeker && !idea)
        throw new HTTPException(403, { message: 'You can only see athletes in your crews, and traders suggested today.' })
      // A quiet scout (a private athlete; see liveRow) gets exactly the card any public wallet gets:
      // CoinGecko's numbers under the crew's nickname, nothing from Tailgate. Anything different
      // (blank numbers, percentages) would itself say that the wallet uses Tailgate.
      if (scouted && isAthlete && !seeker) quietAs = (scouted as { label: string | null }).label
      // A public wallet you scout is public on chain anyway; a Seeker on the board is percentages only.
      percentagesOnly = !!isAthlete && quietAs === undefined
      scoutable = !scouted && (!!seeker || idea)
    }
  }
  const athlete = await c.env.DB.prepare(
    `SELECT a.sgt_mint, a.skr_name, a.show_amounts, (SELECT label FROM crew_members m WHERE m.wallet = ? AND m.label IS NOT NULL
         AND (m.crew_id IN (SELECT id FROM crews WHERE is_demo = 1)
           OR m.crew_id IN (SELECT crew_id FROM crew_members WHERE wallet = ? AND scouted_by IS NULL)) LIMIT 1) AS label
     FROM (SELECT ? AS wallet) w LEFT JOIN athletes a ON a.wallet = w.wallet`,
  )
    .bind(wallet, c.var.wallet, wallet)
    .first<{ sgt_mint: string | null; skr_name: string | null; show_amounts: number | null; label: string | null }>()

  const hideAmounts = percentagesOnly || (quietAs === undefined && athlete?.show_amounts === 0 && wallet !== c.var.wallet)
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
    name: quietAs !== undefined ? quietAs : (athlete?.skr_name ?? athlete?.label ?? null),
    verified: quietAs === undefined && athlete?.sgt_mint != null,
    // A Seeker on the public board you don't share a crew with: you can follow them as a scout.
    scoutable,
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
