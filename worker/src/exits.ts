import { liveRow } from './live-rows'

/** A trader is out of a buy once they've sold at least this share of it: a trim isn't an exit. */
export const EXIT_SHARE = 0.5

/** SQL: trade `x` is no later than sell `s` (time, then id): the running totals up to that sell. */
const upTo = (x: string) => `${x}.block_ts <= s.block_ts AND (${x}.block_ts < s.block_ts OR ${x}.id <= s.id)`

/**
 * SQL for the sell by which `wallet` was out of `token` they held at time `from`: the first one
 * by which their sells since add up to EXIT_SHARE of their bag, which is what they already held
 * (known buys less sells before `from`, never below zero) plus everything they bought from `from`
 * on. So neither a trim of an old bag nor a trim while they keep adding counts as getting out.
 * `expr` reads from that sell (`s`); null while they still hold most of it.
 */
export function halfSoldSql(wallet: string, token: string, from: string, expr: string) {
  return `(SELECT ${expr} FROM trades s
    WHERE s.wallet = ${wallet} AND s.token_address = ${token} AND s.side = 'sell' AND s.block_ts > ${from}
      AND (SELECT SUM(s2.token_amount) FROM trades s2 WHERE s2.wallet = s.wallet AND s2.token_address = s.token_address
        AND s2.side = 'sell' AND s2.block_ts > ${from} AND ${upTo('s2')})
      >= ${EXIT_SHARE} * (
        MAX(0, COALESCE((SELECT SUM(CASE WHEN p.side = 'buy' THEN p.token_amount ELSE -p.token_amount END)
          FROM trades p WHERE p.wallet = s.wallet AND p.token_address = s.token_address AND p.block_ts < ${from}), 0))
        + COALESCE((SELECT SUM(b2.token_amount) FROM trades b2 WHERE b2.wallet = s.wallet
          AND b2.token_address = s.token_address AND b2.side = 'buy' AND b2.block_ts >= ${from} AND ${upTo('b2')}), 0))
    ORDER BY s.block_ts, s.id LIMIT 1)`
}

/** SQL for the sell that took the trader out of a buy (`t`), by the rule above. */
export function exitSellSql(t: string, expr: string) {
  return halfSoldSql(`${t}.wallet`, `${t}.token_address`, `${t}.block_ts`, expr)
}

/**
 * SQL, inside exitSellSql's `expr`, for the average price the trader sold at on the way out
 * (every sell since the buy, up to the exit, weighted by amount): a trim at the top counts.
 */
export function exitAvgPriceSql(t: string) {
  return `(SELECT SUM(s3.volume_usd) / NULLIF(SUM(s3.token_amount), 0) FROM trades s3 WHERE s3.wallet = s.wallet
    AND s3.token_address = s.token_address AND s3.side = 'sell' AND s3.block_ts > ${t}.block_ts
    AND s3.block_ts <= s.block_ts AND (s3.block_ts < s.block_ts OR s3.id <= s.id))`
}

/**
 * SQL for whether a sell you tailed (`tl` on trade `t`) belongs to a buy you tailed before it:
 * the same trader's buy of the same token, still open (no sell tail of yours that got you out of
 * it, half or more, in between). Trims and the exit itself are part of getting out of that buy,
 * which is scored at your exit; counted on their own too, one exit would score twice. A sell of
 * another trader's, or after you were already out, is scored on its own.
 */
export const CLOSES_SQL = `(t.side = 'sell' AND EXISTS (SELECT 1 FROM tails b JOIN trades bt ON bt.id = b.trade_id
  WHERE b.wallet = tl.wallet AND bt.token_address = t.token_address AND bt.side = 'buy' AND bt.wallet = t.wallet
    AND b.created_at < tl.created_at
    AND NOT EXISTS (SELECT 1 FROM tails c JOIN trades ct ON ct.id = c.trade_id WHERE c.wallet = tl.wallet
      AND ct.token_address = t.token_address AND ct.side = 'sell' AND ct.wallet = bt.wallet
      AND c.created_at > b.created_at
      AND c.created_at < tl.created_at AND (c.share IS NULL OR c.share >= ${EXIT_SHARE * 100}))))`

/** When the trader was out of a crew member's buy (by the rule above), or null; null for anything else. */
export async function crewTradeSoldAt(db: D1Database, crewId: string, tradeId: string, mint: string) {
  const row = await db
    .prepare(
      `SELECT ${exitSellSql('t', 's.block_ts')} AS sold FROM trades t
       JOIN crew_members m ON m.wallet = t.wallet AND m.crew_id = ? AND ${liveRow('m')}
       WHERE t.id = ? AND t.token_address = ? AND t.side = 'buy'`,
    )
    .bind(crewId, tradeId, mint)
    .first<{ sold: number | null }>()
  return row?.sold ?? null
}
