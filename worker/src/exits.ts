/** A trader is out of a buy once they've sold at least this share of it: a trim isn't an exit. */
export const EXIT_SHARE = 0.5

/**
 * SQL for the sell that took the trader (`t`, a buy) out: the first one by which they'd sold
 * EXIT_SHARE of what they bought, counting every sell since. `expr` reads from that sell (`s`);
 * null while they still hold most of it.
 */
export function exitSellSql(t: string, expr: string) {
  return `(SELECT ${expr} FROM trades s
    WHERE s.wallet = ${t}.wallet AND s.token_address = ${t}.token_address AND s.side = 'sell' AND s.block_ts > ${t}.block_ts
      AND (SELECT SUM(s2.token_amount) FROM trades s2 WHERE s2.wallet = s.wallet AND s2.token_address = s.token_address
        AND s2.side = 'sell' AND s2.block_ts > ${t}.block_ts
        AND (s2.block_ts < s.block_ts OR (s2.block_ts = s.block_ts AND s2.id <= s.id))) >= ${EXIT_SHARE} * ${t}.token_amount
    ORDER BY s.block_ts, s.id LIMIT 1)`
}

/**
 * SQL for whether a sell you tailed (`tl` on trade `t`) closes a buy you tailed of the same token:
 * one before it, with no other sell tail of that token in between. Scored on that buy instead.
 */
export const CLOSES_SQL = `(t.side = 'sell' AND EXISTS (SELECT 1 FROM tails b JOIN trades bt ON bt.id = b.trade_id
  WHERE b.wallet = tl.wallet AND bt.token_address = t.token_address AND bt.side = 'buy' AND b.created_at < tl.created_at
    AND NOT EXISTS (SELECT 1 FROM tails c JOIN trades ct ON ct.id = c.trade_id WHERE c.wallet = tl.wallet
      AND ct.token_address = t.token_address AND ct.side = 'sell' AND c.created_at > b.created_at
      AND c.created_at < tl.created_at)))`
