import { CoinGecko } from './coingecko'
import type { Env } from './env'
import { normalizeTrades, QUOTE_TOKENS, type Trade } from './trades'

export const FRESH_MS = 2 * 60_000
/** Token names looked up per sync: two CoinGecko calls at most. */
export const TOKEN_NAMES_PER_SYNC = 60

const WEEK_MS = 7 * 24 * 3600_000

// Re-read this much before the last sync, so trades indexed late are not missed.
const OVERLAP_MS = 15 * 60_000

/**
 * Pulls a wallet's trades from CoinGecko into D1: the last 7 days on first sync, then only
 * what is new since the previous sync (small responses keep the cron within CPU limits).
 * Skips wallets synced in the last 2 minutes unless forced. Returns trades seen for the first time.
 */
export async function syncWallet(env: Env, wallet: string, opts: { force?: boolean } = {}): Promise<Trade[]> {
  const now = Date.now()
  const row = await env.DB.prepare('SELECT synced_at, backfill_to FROM wallet_sync WHERE wallet = ?')
    .bind(wallet)
    .first<{ synced_at: number; backfill_to: number | null }>()
  if (!opts.force && row && now - row.synced_at < FRESH_MS) return []

  const cg = new CoinGecko(env)
  const incremental = row ? { from: new Date(Math.max(row.synced_at - OVERLAP_MS, now - WEEK_MS)), to: new Date(now) } : {}
  const recent = await cg.walletTrades(wallet, { ...incremental, maxPages: 3 })
  const raw = [...recent.trades]
  // How far back this wallet's week has been read, when a page limit stopped short of it: the
  // oldest trade reached. A busy wallet's first sync can stop there; later syncs read on back.
  const oldest = (list: { attributes: { block_timestamp: string } }[]) =>
    Math.min(...list.map((t) => Date.parse(t.attributes.block_timestamp)))
  let backfillTo: number | null = recent.more && recent.trades.length ? oldest(recent.trades) : null
  if (!backfillTo && row?.backfill_to && row.backfill_to > now - WEEK_MS) {
    const older = await cg.walletTrades(wallet, { from: new Date(now - WEEK_MS), maxPages: 1, to: new Date(row.backfill_to) })
    raw.push(...older.trades)
    backfillTo = older.more && older.trades.length ? oldest(older.trades) : null
  }
  const trades = raw.flatMap((t) => normalizeTrades(wallet, t))

  const existing = new Set<string>()
  for (const ids of chunkIds(trades.map((t) => t.id))) {
    const res = await env.DB.prepare(`SELECT id FROM trades WHERE id IN (${ids.map(() => '?').join(',')})`)
      .bind(...ids)
      .all<{ id: string }>()
    for (const r of res.results) existing.add(r.id)
  }
  const fresh = trades.filter((t) => !existing.has(t.id))

  const stmts = fresh.map((t) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO trades (id, wallet, block_ts, tx_hash, side, token_address, quote_address,
        token_amount, price_usd, volume_usd, pool_dex, is_anomalous) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    ).bind(
      t.id,
      t.wallet,
      t.blockTs,
      t.txHash,
      t.side,
      t.tokenAddress,
      t.quoteAddress,
      t.tokenAmount,
      t.priceUsd,
      t.volumeUsd,
      t.poolDex,
      t.isAnomalous ? 1 : 0,
    ),
  )
  stmts.push(
    env.DB.prepare(
      `INSERT INTO wallet_sync (wallet, synced_at, backfill_to) VALUES (?, ?, ?)
       ON CONFLICT (wallet) DO UPDATE SET synced_at = excluded.synced_at, backfill_to = excluded.backfill_to`,
    ).bind(wallet, now, backfillTo),
  )
  const results = await env.DB.batch<{ id: string }>(stmts)
  // A sync racing this one (the cron and a feed opening) may have stored some first: only the rows
  // this run inserted are new, so the same trade is never pushed twice.
  const inserted = new Set(results.slice(0, fresh.length).flatMap((r) => r.results.map((x) => x.id)))
  const mine = fresh.filter((t) => inserted.has(t.id))
  // Names and logos for this wallet's tokens still without them, a bounded few at a time: a busy
  // wallet's first sync can bring hundreds, and each 30 cost a call out of the run's 50. The rest,
  // and any that failed (CoinGecko busy), are filled in by the next syncs. A failure here never
  // costs the caller its new trades: they're stored, and only announced if returned.
  const nameless = await env.DB.prepare(
    `SELECT DISTINCT token_address AS a FROM trades
     WHERE wallet = ? AND token_address NOT IN (SELECT address FROM tokens) LIMIT ${TOKEN_NAMES_PER_SYNC}`,
  )
    .bind(wallet)
    .all<{ a: string }>()
  await ensureTokenMeta(
    env,
    nameless.results.map((r) => r.a),
  ).catch((err) => console.error('token meta failed', wallet, String(err)))
  return mine
}

/** Fetches symbol, name and logo for tokens we have not seen yet. */
export async function ensureTokenMeta(env: Env, addresses: string[]) {
  const wanted = [...new Set(addresses)].filter((a) => !QUOTE_TOKENS.has(a))
  if (!wanted.length) return
  const known = new Set<string>()
  for (const ids of chunkIds(wanted)) {
    const res = await env.DB.prepare(`SELECT address FROM tokens WHERE address IN (${ids.map(() => '?').join(',')})`)
      .bind(...ids)
      .all<{ address: string }>()
    for (const r of res.results) known.add(r.address)
  }
  const missing = wanted.filter((a) => !known.has(a))
  if (!missing.length) return
  const meta = await new CoinGecko(env).tokensMeta(missing)
  const now = Date.now()
  await env.DB.batch(
    meta.map((m) =>
      env.DB.prepare(
        'INSERT INTO tokens (address, symbol, name, image_url, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (address) DO UPDATE SET symbol = excluded.symbol, name = excluded.name, image_url = excluded.image_url, updated_at = excluded.updated_at',
      ).bind(m.address, m.symbol, m.name, m.imageUrl, now),
    ),
  )
}

/** D1 allows at most 100 bound parameters per statement. */
function chunkIds(ids: string[], size = 90) {
  const out: string[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}

export interface TradeRow {
  id: string
  wallet: string
  block_ts: number
  tx_hash: string
  side: 'buy' | 'sell'
  token_address: string
  quote_address: string
  token_amount: number
  price_usd: number
  volume_usd: number
  pool_dex: string | null
  is_anomalous: number
}

export function rowToTrade(r: TradeRow): Trade {
  return {
    id: r.id,
    wallet: r.wallet,
    blockTs: r.block_ts,
    txHash: r.tx_hash,
    side: r.side,
    tokenAddress: r.token_address,
    quoteAddress: r.quote_address,
    tokenAmount: r.token_amount,
    priceUsd: r.price_usd,
    volumeUsd: r.volume_usd,
    poolDex: r.pool_dex,
    isAnomalous: r.is_anomalous === 1,
  }
}
