import { type Address, createSolanaRpc } from '@solana/kit'
import { liveRow } from './live-rows'

/** A trader is out of a buy once they've sold at least this share of it: a trim isn't an exit. */
export const EXIT_SHARE = 0.5

/**
 * Slack on that line, as a share of the bag: a wallet's "sell half" of an odd balance, or sums
 * that don't add up exactly in floating point, still land a hair under it and still count.
 */
const EXIT_SLACK = 1e-4
/** The share the sells must reach: EXIT_SHARE, less the slack. */
const EXIT_LINE = EXIT_SHARE * (1 - EXIT_SLACK)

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
      >= ${EXIT_LINE} * (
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
export async function crewTradeSoldAt(db: D1Database, crewId: string, tradeId: string, mint: string, holdings?: Holdings) {
  const buy = await db
    .prepare(
      `SELECT t.id, t.wallet, t.token_address, t.block_ts FROM trades t
       JOIN crew_members m ON m.wallet = t.wallet AND m.crew_id = ? AND ${liveRow('m')}
       WHERE t.id = ? AND t.token_address = ? AND t.side = 'buy'`,
    )
    .bind(crewId, tradeId, mint)
    .first<BuyRef>()
  if (!buy) return null
  return (await exitsOf(db, [buy], holdings)).get(buy.id)?.at ?? null
}

export interface BuyRef {
  id: string
  wallet: string
  token_address: string
  block_ts: number
}

export interface LedgerRow {
  id: string
  side: string
  block_ts: number
  token_amount: number | null
  volume_usd: number | null
}

export interface Exit {
  /** The sell that took them out. */
  id: string
  at: number
  /** What they sold at on the way out, every sell since the buy up to this one; 0 when unknown. */
  avgPriceUsd: number
}

/**
 * The exit rule of halfSoldSql, worked over one trader's trades of one token in (time, id) order.
 * The SQL form re-sums the history for every sell, which reads rows by the square of a busy
 * trader's history; this reads it once.
 */
export function exitFromLedger(ledger: LedgerRow[], from: number, unseen = 0): Exit | null {
  // `unseen`: tokens they held from before the trades Tailgate has read (an old bag), counted
  // as held before the buy.
  let held = Math.max(0, unseen)
  let sold = 0
  let soldUsd = 0
  let bought = 0
  let anySold = false
  for (const x of ledger) {
    const amt = x.token_amount ?? 0
    if (x.block_ts < from) {
      held += x.side === 'buy' ? amt : -amt
      continue
    }
    if (x.side === 'buy') {
      bought += amt
      continue
    }
    if (x.side !== 'sell' || x.block_ts <= from) continue
    sold += amt
    soldUsd += x.volume_usd ?? 0
    if (x.token_amount != null) anySold = true
    if (anySold && sold >= EXIT_LINE * (Math.max(0, held) + bought))
      return { at: x.block_ts, avgPriceUsd: sold > 0 ? soldUsd / sold : 0, id: x.id }
  }
  return null
}

/** What a ledger says they hold now: every buy less every sell Tailgate has read. */
export function ledgerBalance(ledger: LedgerRow[]) {
  return ledger.reduce((n, x) => n + (x.side === 'buy' ? 1 : x.side === 'sell' ? -1 : 0) * (x.token_amount ?? 0), 0)
}

/**
 * A wallet's live balance of a token, in whole tokens (as trades count them); null when it
 * couldn't be read.
 */
export type Holdings = (wallet: string, mint: string) => Promise<number | null>

/** Live balances on chain, over the worker's RPC: every token account of the mint, either program. */
export function chainHoldings(rpcUrl: string): Holdings {
  const rpc = createSolanaRpc(rpcUrl)
  return async (wallet, mint) => {
    try {
      const { value } = await rpc.getTokenAccountsByOwner(wallet as Address, { mint: mint as Address }, { encoding: 'jsonParsed' }).send()
      return value.reduce((n, a) => {
        const amount = (a.account.data as { parsed?: { info?: { tokenAmount?: { uiAmountString?: string } } } }).parsed?.info?.tokenAmount
          ?.uiAmountString
        return n + (Number(amount) || 0)
      }, 0)
    } catch {
      return null
    }
  }
}

/**
 * Live balances checked per exitsOf call at most: each is an outbound call, and a request has
 * few. Exits past it wait, unshown, for a later call to check them.
 */
export const BALANCE_CHECKS = 4

/** Pairs per ledger query: two bound values each, inside D1's 100. */
const PAIRS_PER_QUERY = 40

/** Ids per lookup, inside D1's 100 bound values. */
const IDS_PER_QUERY = 90

/**
 * Each buy's exit by the rule above, keyed by buy id; buys still held are absent. Kept on the buy
 * once worked out, so a feed page reads its buys, not their traders' histories. A trigger forgets
 * it when a trade in that token comes in (migration 0015).
 *
 * Tailgate reads a week of trades, so a trader may hold a bag from before it: trimming that bag
 * would look like selling out of a small new buy. With `holdings`, an exit the ledger finds is
 * checked against the trader's live balance: what they hold beyond what their read trades explain
 * is that older bag, and counts as held before the buy.
 */
export async function exitsOf(db: D1Database, buys: BuyRef[], holdings?: Holdings) {
  const out = new Map<string, Exit>()
  if (!buys.length) return out
  const stored = new Map<string, { exit_known: number; exit_id: string | null; exit_at: number | null; exit_price: number | null }>()
  const ids = [...new Set(buys.map((b) => b.id))]
  // Without migration 0015's columns (a worker deployed ahead of it), every exit is worked out
  // from the ledger and nothing is kept: slower, never wrong, and the feed stays up.
  let canKeep = true
  try {
    for (let i = 0; i < ids.length; i += IDS_PER_QUERY) {
      const chunk = ids.slice(i, i + IDS_PER_QUERY)
      const rows = (
        await db
          .prepare(`SELECT id, exit_known, exit_id, exit_at, exit_price FROM trades WHERE id IN (${chunk.map(() => '?').join(',')})`)
          .bind(...chunk)
          .all<{ id: string; exit_known: number; exit_id: string | null; exit_at: number | null; exit_price: number | null }>()
      ).results
      for (const r of rows) stored.set(r.id, r)
    }
  } catch (err) {
    if (!/no such column/i.test(String(err))) throw err
    stored.clear()
    canKeep = false
  }
  const todo: BuyRef[] = []
  for (const b of buys) {
    const s = stored.get(b.id)
    if (s?.exit_known !== 1) todo.push(b)
    else if (s.exit_id != null && s.exit_at != null) out.set(b.id, { at: s.exit_at, avgPriceUsd: s.exit_price ?? 0, id: s.exit_id })
  }
  if (!todo.length) return out

  const pairs = [...new Map(todo.map((b) => [`${b.wallet}|${b.token_address}`, b])).values()]
  const ledgers = new Map<string, LedgerRow[]>()
  // The table's newest row before the ledgers are read: a write-back is skipped if its pair has
  // gained a row since. Rowids only grow, so the check reads just the rows added since then.
  const before = canKeep ? ((await db.prepare('SELECT MAX(rowid) AS m FROM trades').first<{ m: number | null }>())?.m ?? 0) : 0
  for (let i = 0; i < pairs.length; i += PAIRS_PER_QUERY) {
    const chunk = pairs.slice(i, i + PAIRS_PER_QUERY)
    const rows = (
      await db
        .prepare(
          `SELECT id, wallet, token_address, side, block_ts, token_amount, volume_usd FROM trades
           WHERE ${chunk.map(() => '(wallet = ? AND token_address = ?)').join(' OR ')}
           ORDER BY block_ts, id`,
        )
        .bind(...chunk.flatMap((b) => [b.wallet, b.token_address]))
        .all<LedgerRow & { wallet: string; token_address: string }>()
    ).results
    for (const r of rows) {
      const key = `${r.wallet}|${r.token_address}`
      const list = ledgers.get(key)
      if (list) list.push(r)
      else ledgers.set(key, [r])
    }
  }
  // Exits by the ledger alone first; then the pairs behind them get their live balance checked.
  const found = new Map(todo.map((b) => [b.id, exitFromLedger(ledgers.get(`${b.wallet}|${b.token_address}`) ?? [], b.block_ts)]))
  const unseen = new Map<string, number | null>()
  if (holdings) {
    const toCheck = [...new Set(todo.filter((b) => found.get(b.id)).map((b) => `${b.wallet}|${b.token_address}`))]
    await Promise.all(
      toCheck.slice(0, BALANCE_CHECKS).map(async (key) => {
        const [wallet, mint] = key.split('|') as [string, string]
        const now = await holdings(wallet, mint)
        unseen.set(key, now == null ? null : Math.max(0, now - ledgerBalance(ledgers.get(key) ?? [])))
      }),
    )
  }
  const remember: D1PreparedStatement[] = []
  for (const b of todo) {
    const key = `${b.wallet}|${b.token_address}`
    let exit = found.get(b.id) ?? null
    const extra = unseen.get(key)
    // With holdings, an exit counts only once checked: an old bag can undo it. Unchecked (over the
    // cap, or the read failed), it isn't shown, used to refuse a tail or alerted on, and isn't
    // kept: a later call checks it. Held is held either way.
    if (holdings && exit && extra == null) continue
    if (exit && extra) exit = exitFromLedger(ledgers.get(key) ?? [], b.block_ts, extra)
    if (exit) out.set(b.id, exit)
    if (!canKeep) continue
    remember.push(
      db
        .prepare(
          `UPDATE trades SET exit_known = 1, exit_id = ?, exit_at = ?, exit_price = ?
           WHERE id = ? AND NOT EXISTS (SELECT 1 FROM trades x WHERE x.rowid > ? AND +x.wallet = ? AND +x.token_address = ?)`,
        )
        .bind(exit?.id ?? null, exit?.at ?? null, exit?.avgPriceUsd ?? null, b.id, before, b.wallet, b.token_address),
    )
  }
  // Keeping them is a saving, not a must: a failed write is worked out again next time.
  if (remember.length) await db.batch(remember).catch(() => undefined)
  return out
}

/** A tailed buy of yours: from when (your swap, else when you reported it) your own exit counts. */
export interface OwnRef {
  id: string
  token_address: string
  from: number
}

/**
 * Your own exit from each tailed buy, by the same half-sold rule, over your trades read once per
 * token: when, and the price of the sell that took you out. Absent while you hold.
 */
export async function ownExits(db: D1Database, wallet: string, refs: OwnRef[]) {
  const out = new Map<string, { at: number; priceUsd: number | null }>()
  const tokens = [...new Set(refs.map((r) => r.token_address))]
  const ledger = new Map<string, (LedgerRow & { price_usd: number | null })[]>()
  for (let i = 0; i < tokens.length; i += IDS_PER_QUERY) {
    const chunk = tokens.slice(i, i + IDS_PER_QUERY)
    const { results } = await db
      .prepare(
        `SELECT id, token_address, side, block_ts, token_amount, volume_usd, price_usd FROM trades
         WHERE wallet = ? AND token_address IN (${chunk.map(() => '?').join(',')}) ORDER BY block_ts, id`,
      )
      .bind(wallet, ...chunk)
      .all<LedgerRow & { token_address: string; price_usd: number | null }>()
    for (const row of results) {
      const rows = ledger.get(row.token_address) ?? []
      rows.push(row)
      ledger.set(row.token_address, rows)
    }
  }
  for (const r of refs) {
    const rows = ledger.get(r.token_address)
    const exit = rows ? exitFromLedger(rows, r.from) : null
    if (exit) out.set(r.id, { at: exit.at, priceUsd: rows!.find((x) => x.id === exit.id)?.price_usd ?? null })
  }
  return out
}
