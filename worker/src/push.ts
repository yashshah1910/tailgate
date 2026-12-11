import { liveRow } from './live-rows'
import type { Env } from './env'
import { syncWallet } from './sync'
import type { Trade } from './trades'
import { relabelAutoScouts, SUGGESTED_FOR_MS } from './scout-ideas'
import { leaderNameSql, visibleSql } from './leader-name'
import { chainHoldings, EXIT_SHARE, exitsOf, halfSoldSql } from './exits'

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'
const NOTIFY_WINDOW_MS = 30 * 60_000
/** A scout's trades push only for buys this big: their small moves wait in the feed. */
export const SCOUT_PUSH_MIN_USD = 1000
/** At most one scout push per device in this window, however many scouts trade. */
export const SCOUT_PUSH_GAP_MS = 15 * 60_000

export function shortWallet(w: string) {
  return `${w.slice(0, 4)}…${w.slice(-4)}`
}

export function formatUsd(v: number) {
  return v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(v < 10 ? 2 : 0)}`
}

/** "maya.skr bought $48 of BONK" (or "bought BONK" when the athlete hides amounts). */
export function tradeHeadline(name: string, trade: Pick<Trade, 'side' | 'volumeUsd'>, symbol: string, showAmounts: boolean) {
  const verb = trade.side === 'buy' ? 'bought' : 'sold'
  return showAmounts ? `${name} ${verb} ${formatUsd(trade.volumeUsd)} of ${symbol}` : `${name} ${verb} ${symbol}`
}

/**
 * The one notification a crewmate gets for this batch of someone's trades: a single trade reads as
 * itself, several become one digest ("dan made 3 trades: bought BONK, sold JUP and 1 more").
 */
export function digestHeadline(name: string, trades: (Pick<Trade, 'side' | 'volumeUsd'> & { symbol: string })[], showAmounts: boolean) {
  if (trades.length === 1) return tradeHeadline(name, trades[0]!, trades[0]!.symbol, showAmounts)
  const shown = trades.slice(0, 2).map((t) => `${t.side === 'buy' ? 'bought' : 'sold'} ${t.symbol}`)
  const more = trades.length - shown.length
  return `${name} made ${trades.length} trades: ${shown.join(', ')}${more ? ` and ${more} more` : ''}`
}

async function sendPushes(messages: { to: string; title: string; body: string; data: Record<string, unknown>; channelId?: string }[]) {
  for (let i = 0; i < messages.length; i += 100) {
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(messages.slice(i, i + 100)),
    })
    if (!res.ok) console.error('expo push failed', res.status, await res.text())
  }
}

/** SQL for when a tail (`tl`) happened: your own synced swap's time, else when it was recorded. */
export const YOUR_TAIL_AT = `COALESCE((SELECT ys.block_ts FROM trades ys WHERE ys.tx_hash = tl.tx_signature AND ys.wallet = tl.wallet
  LIMIT 1), tl.created_at)`

/**
 * SQL for when you got out of a buy tail's token (`tl` on trade `t`): by the same half-sold rule
 * as the trader (so a small trim of yours doesn't end the tail or silence the alert), from your
 * own synced sells; else a sell you tailed whose swap isn't synced yet (it's verified on chain
 * when reported, and counted as getting out until its size is known). `col`
 * picks the price or the time; null while you hold.
 */
export function yourExitSql(col: 'price_usd' | 'block_ts') {
  return `COALESCE(
    ${halfSoldSql('tl.wallet', 't.token_address', YOUR_TAIL_AT, `s.${col}`)},
    ${yourTailExitSql(col)})`
}

/**
 * yourExitSql's second half alone: a sell you tailed whose swap isn't synced yet. Me works the
 * first half out in code (ownExits) instead of re-reading your history per sell.
 */
export function yourTailExitSql(col: 'price_usd' | 'block_ts') {
  return `(SELECT ${col === 'price_usd' ? 'st.price_usd' : 'ts.created_at'} FROM tails ts JOIN trades st ON st.id = ts.trade_id
       WHERE ts.wallet = tl.wallet AND st.token_address = t.token_address AND st.side = 'sell'
         -- The same trader's sell: another trader's is a call of its own, scored on its own.
         AND st.wallet = t.wallet
         AND ts.created_at > tl.created_at
         -- Only until its swap is synced: then its size is known and the half-sold rule above decides.
         AND NOT EXISTS (SELECT 1 FROM trades yt WHERE yt.tx_hash = ts.tx_signature AND yt.wallet = ts.wallet)
         -- A trim (under half of what you held, as the app reported it) isn't getting out.
         AND (ts.share IS NULL OR ts.share >= ${EXIT_SHARE * 100})
       ORDER BY ts.created_at LIMIT 1)`
}

/**
 * SQL for whether you've sold out of a buy tail's token (`tl` on trade `t`) by tailing anyone's
 * sell, half or more, its swap not synced yet. Not an exit price for this buy (that's the same trader's, above), but
 * enough to know you no longer hold it: no "sell too" for what you've already sold.
 */
export const YOU_SOLD_BY_TAIL_SQL = `EXISTS (SELECT 1 FROM tails ys JOIN trades yst ON yst.id = ys.trade_id
  WHERE ys.wallet = tl.wallet AND yst.token_address = t.token_address AND yst.side = 'sell'
    AND ys.created_at > tl.created_at AND (ys.share IS NULL OR ys.share >= ${EXIT_SHARE * 100})
    -- Until its swap is synced: then your own sells decide, by the half-sold rule.
    AND NOT EXISTS (SELECT 1 FROM trades yy WHERE yy.tx_hash = ys.tx_signature AND yy.wallet = ys.wallet))`

/** How long a trader you tailed is read every run with pushes off: the Feed's banner needs their sell too. */
const BANNER_WATCH_DAYS = 3

/** How long after you tail a buy you're told when the trader sells. */
export const EXIT_ALERT_DAYS = 30

/**
 * Copying someone in is half the trade: when they sell a token whose buy you tailed, you're told,
 * so you're not left holding after they've gone. Only while you'd still see their trades: a live
 * row in a crew you're really in, or the public demo crew. Returns the devices told, so the
 * ordinary crew push doesn't tell them again.
 */
export async function notifyTailers(env: Env, wallet: string, recent: Pick<Trade, 'id' | 'side' | 'tokenAddress' | 'blockTs'>[]) {
  const told = new Set<string>()
  const sells = recent.filter((t) => t.side === 'sell')
  if (!sells.length) return told
  const sold = [...new Set(sells.map((t) => t.tokenAddress))].slice(0, 90)
  // One row per tail and device. Not for someone who has already sold it since their own swap.
  const candidates = (
    await env.DB.prepare(
      `SELECT tl.tx_signature AS tail, p.token AS device, t.id AS trade_id, t.wallet, t.block_ts, t.token_address,
         ${leaderNameSql('t.wallet', 'tl.wallet')} AS name
       FROM tails tl JOIN trades t ON t.id = tl.trade_id JOIN push_tokens p ON p.wallet = tl.wallet
       WHERE t.wallet = ? AND t.side = 'buy' AND tl.created_at > ? AND tl.exit_alerted_at IS NULL
         AND t.token_address IN (${sold.map(() => '?').join(',')})
         AND ${visibleSql('t.wallet', 'tl.wallet')}
         AND ${yourExitSql('block_ts')} IS NULL AND NOT ${YOU_SOLD_BY_TAIL_SQL}`,
    )
      .bind(wallet, Date.now() - EXIT_ALERT_DAYS * 86_400_000, ...sold)
      .all<{
        tail: string
        device: string
        trade_id: string
        wallet: string
        block_ts: number
        token_address: string
        name: string | null
      }>()
  ).results
  // Out, not trimming: they've sold at least half of what they bought.
  const exits = candidates.length
    ? await exitsOf(
        env.DB,
        candidates.map((r) => ({ block_ts: r.block_ts, id: r.trade_id, token_address: r.token_address, wallet: r.wallet })),
        chainHoldings(env.SOLANA_RPC_URL),
      )
    : new Map()
  const rows = candidates.filter((r) => exits.has(r.trade_id))
  if (!rows.length) return told
  // Claim each tail's alert before sending: overlapping syncs of the same trader (each with a
  // different chunk of the sale) can't both push, and a tail is only ever alerted once.
  const tails = [...new Set(rows.map((r) => r.tail))]
  const claimed = new Set<string>()
  for (let i = 0; i < tails.length; i += 90) {
    const group = tails.slice(i, i + 90)
    const res = await env.DB.prepare(
      `UPDATE tails SET exit_alerted_at = ? WHERE tx_signature IN (${group.map(() => '?').join(',')}) AND exit_alerted_at IS NULL
       RETURNING tx_signature`,
    )
      .bind(Date.now(), ...group)
      .all<{ tx_signature: string }>()
    for (const r of res.results) claimed.add(r.tx_signature)
  }
  // Per device, every token it was claimed for: one push naming them all.
  const byDevice = new Map<string, { tokens: string[]; name: string | null }>()
  for (const r of rows) {
    if (!claimed.has(r.tail)) continue
    const d = byDevice.get(r.device) ?? { tokens: [], name: r.name }
    if (!d.tokens.includes(r.token_address)) d.tokens.push(r.token_address)
    byDevice.set(r.device, d)
  }
  if (!byDevice.size) return told
  const symbols = new Map(
    (
      await env.DB.prepare(`SELECT address, symbol FROM tokens WHERE address IN (${sold.map(() => '?').join(',')})`)
        .bind(...sold)
        .all<{ address: string; symbol: string | null }>()
    ).results.map((r) => [r.address, r.symbol]),
  )
  const symbol = (a: string) => symbols.get(a) ?? shortWallet(a)
  await sendPushes(
    [...byDevice].map(([device, d]) => {
      const first = d.tokens[0]!
      const sell = sells.filter((t) => t.tokenAddress === first).reduce((a, b) => (b.blockTs > a.blockTs ? b : a))
      told.add(device)
      const more = d.tokens.length - 1
      return {
        to: device,
        title: `${d.name ?? shortWallet(wallet)} sold ${symbol(first)}${more ? ` and ${more} more you tailed` : ''}`,
        body: 'You tailed their buy. Tap to see where it stands, or sell too.',
        channelId: 'crew-trades',
        // exit: opened as the trader's exit from a position you hold (the screen reads as a sale).
        data: { at: sell.blockTs, exit: 1, side: 'sell', token: sell.tokenAddress, tradeId: sell.id, wallet },
      }
    }),
  )
  return told
}

/** How far back a stored sale can still be news for an alert that never went out. */
const RETRY_EXIT_DAYS = 3

/**
 * A sale already stored, whose tailers were never told: the balance check that confirms an exit
 * was over its cap or failed in the sync that brought it, and that sync doesn't come again.
 * Each cron run gives such a trader's recent sales another go. Settled exits are kept on the
 * trade, so this costs a query unless a check is still owed.
 */
export async function retryExitAlerts(env: Env, wallet: string) {
  const now = Date.now()
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.token_address, s.block_ts FROM trades s
     WHERE s.wallet = ? AND s.side = 'sell' AND s.block_ts > ? AND EXISTS (
       SELECT 1 FROM tails tl JOIN trades t ON t.id = tl.trade_id
       WHERE t.wallet = s.wallet AND t.token_address = s.token_address AND t.side = 'buy' AND t.block_ts < s.block_ts
         AND tl.exit_alerted_at IS NULL AND tl.created_at > ?
         AND EXISTS (SELECT 1 FROM push_tokens p WHERE p.wallet = tl.wallet))
     ORDER BY s.block_ts DESC LIMIT 20`,
  )
    .bind(wallet, now - RETRY_EXIT_DAYS * 86_400_000, now - EXIT_ALERT_DAYS * 86_400_000)
    .all<{ id: string; token_address: string; block_ts: number }>()
  if (!results.length) return
  await notifyTailers(
    env,
    wallet,
    results.map((r) => ({ blockTs: r.block_ts, id: r.id, side: 'sell' as const, tokenAddress: r.token_address })),
  )
}

/** Notifies crewmates about trades made in the last 30 minutes. */
export async function notifyCrewmates(env: Env, wallet: string, trades: Trade[]) {
  const recent = trades.filter((t) => !t.isAnomalous && Date.now() - t.blockTs < NOTIFY_WINDOW_MS)
  if (!recent.length) return
  const told = await notifyTailers(env, wallet, recent)
  const who = await env.DB.prepare('SELECT skr_name, sgt_mint, show_amounts FROM athletes WHERE wallet = ?')
    .bind(wallet)
    .first<{ skr_name: string | null; sgt_mint: string | null; show_amounts: number }>()
  // One row per device, even when the two share several crews: nobody gets the same push twice.
  // Only real members are told; the trader's own row in that crew (member or scout, and its
  // nickname) decides how they're named and whether dollars show.
  const recipients = (
    await env.DB.prepare(
      `SELECT p.token, p.scout_pushed_at,
         -- A crewmate's trade opens in a crew you share as crewmates, under their own name there.
         COALESCE(MIN(CASE WHEN m1.scouted_by IS NULL THEN m2.crew_id END), MIN(m2.crew_id)) AS crew_id,
         CASE WHEN MIN(m1.scouted_by IS NOT NULL) = 0 THEN MAX(CASE WHEN m1.scouted_by IS NULL THEN m1.label END)
           ELSE MAX(m1.label) END AS label,
         MIN(m1.scouted_by IS NOT NULL) AS as_scout FROM crew_members m1
       JOIN crew_members m2 ON m2.crew_id = m1.crew_id AND m2.wallet != m1.wallet AND m2.scouted_by IS NULL
       JOIN push_tokens p ON p.wallet = m2.wallet
       WHERE m1.wallet = ? AND ${liveRow('m1')}
       GROUP BY p.token`,
    )
      .bind(wallet)
      .all<{ token: string; scout_pushed_at: number; crew_id: string; label: string | null; as_scout: number }>()
  ).results
    // as_scout is 0 when the trader is a real crewmate in any crew this device shares: friends first.
    // A scout is someone you watch, not a friend: only their big buys, and not more than one
    // scout push per device every 15 minutes, so ten busy scouts can't bury the phone.
    .filter((r) => !r.as_scout || Date.now() - r.scout_pushed_at >= SCOUT_PUSH_GAP_MS)
    // Already told about this sell as someone who tailed it.
    .filter((r) => !told.has(r.token))
  if (!recipients.length) return
  // Symbols in one query, not one per trade.
  const addresses = [...new Set(recent.map((t) => t.tokenAddress))]
  // In groups well under D1's 100 bound values per query: a sniper can touch hundreds of tokens.
  const symbols = new Map<string, string | null>()
  for (let i = 0; i < addresses.length; i += 90) {
    const group = addresses.slice(i, i + 90)
    const rows = await env.DB.prepare(`SELECT address, symbol FROM tokens WHERE address IN (${group.map(() => '?').join(',')})`)
      .bind(...group)
      .all<{ address: string; symbol: string | null }>()
    for (const r of rows.results) symbols.set(r.address, r.symbol)
  }
  const latest = recent.reduce((a, b) => (b.blockTs > a.blockTs ? b : a))
  const listed = [...recent]
    .sort((a, b) => b.blockTs - a.blockTs)
    .map((t) => ({ ...t, symbol: symbols.get(t.tokenAddress) ?? shortWallet(t.tokenAddress) }))
  const bigBuys = listed.filter((t) => t.side === 'buy' && t.volumeUsd >= SCOUT_PUSH_MIN_USD)
  // What a recipient is told about: everything for a crewmate, only the big buys for a scout.
  const shownTo = (r: { as_scout: number }) => (r.as_scout ? bigBuys : listed)
  const titleFor = (r: { label: string | null; as_scout: number }) =>
    digestHeadline(
      who?.skr_name ?? r.label ?? shortWallet(wallet),
      shownTo(r),
      // A wallet with no Tailgate account is public on chain; an athlete's choice holds, and an
      // athlete followed as a scout is shown in percentages, as on the public board.
      who ? who.show_amounts !== 0 && !r.as_scout : true,
    )
  const friends = recipients.filter((r) => !r.as_scout)
  // Claim each device's scout slot before sending: parallel syncs read the same old timestamp, but
  // only one of them gets a row back from this update, so ten busy scouts still make one push.
  const now = Date.now()
  const wanted = bigBuys.length ? recipients.filter((r) => r.as_scout).map((r) => r.token) : []
  const claimed = new Set<string>()
  for (let i = 0; i < wanted.length; i += 90) {
    const group = wanted.slice(i, i + 90)
    const rows = await env.DB.prepare(
      `UPDATE push_tokens SET scout_pushed_at = ? WHERE token IN (${group.map(() => '?').join(',')}) AND scout_pushed_at <= ?
       RETURNING token`,
    )
      .bind(now, ...group, now - SCOUT_PUSH_GAP_MS)
      .all<{ token: string }>()
    for (const r of rows.results) claimed.add(r.token)
  }
  const due = [...friends, ...recipients.filter((r) => r.as_scout && claimed.has(r.token))]
  if (!due.length) return
  // One push per device per sync, however many trades: a busy trader can't flood their crew.
  await sendPushes(
    due.map((r) => {
      const shown = shownTo(r)
      // Opens the trade the title leads with: the newest one this recipient was told about.
      const focus = shown[0] ?? latest
      return {
        to: r.token,
        title: titleFor(r),
        body: shown.length === 1 ? 'Tap to see the chart, or tail it.' : 'Tap to see the latest, or open your feed.',
        // The Android channel the app creates; users can mute it on its own.
        channelId: 'crew-trades',
        data: {
          at: focus.blockTs,
          crewId: r.crew_id,
          // Whose trade: the app checks they haven't since sold before offering a tail of it.
          wallet: focus.wallet,
          price: focus.priceUsd,
          side: focus.side,
          token: focus.tokenAddress,
          tradeId: focus.id,
        },
      }
    }),
  )
}

/** Every 5 minutes: refresh crew members and verified athletes, then push new trades. */
const WATCHED_HEAD_START_MS = 15 * 60_000
const IDLE_SYNC_MS = 30 * 60_000

/**
 * Wallets a five-minute run may read, stalest first. Each costs one to three CoinGecko calls in
 * the usual case, and the Workers Free plan allows 50 outbound calls a run: a run keeps going
 * while a wallet's worst case still fits (see the loop), which covers about 30 quiet wallets and
 * fewer busy ones. On the Paid plan (1,000 a run), raise CRON_SYNC_WALLETS and RUN_CALLS.
 */
/** Outbound calls a run allows itself: the Free plan's 50, less a few for safety. */
const RUN_CALLS = 46
/**
 * A wallet's worst case: three trade pages, a page of older trades, two calls of token names
 * (TOKEN_NAMES_PER_SYNC), four exit balance checks (BALANCE_CHECKS), a push.
 */
const CALLS_PER_WALLET = 11
const BATCH = 3

/**
 * Counts fetches from now until stop(). Requests served by the same isolate meanwhile are counted
 * too, which only makes the run stop sooner.
 */
export function countFetches() {
  const real = globalThis.fetch
  const counter = {
    used: 0,
    stop: () => {
      if (globalThis.fetch === counted) globalThis.fetch = real
    },
  }
  const counted: typeof fetch = (...args) => {
    counter.used++
    return real(...args)
  }
  globalThis.fetch = counted
  return counter
}

export function cronSyncWallets(env: Pick<Env, 'CRON_SYNC_WALLETS'>) {
  const n = Number(env.CRON_SYNC_WALLETS)
  return Number.isInteger(n) && n > 0 ? Math.min(n, 300) : 30
}

export async function runScheduledSync(env: Env) {
  const now = Date.now()
  await relabelAutoScouts(env.DB).catch((err) => console.error('relabel failed', String(err)))
  await env.DB.batch([
    env.DB.prepare('DELETE FROM siws_nonces WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM suggested_wallets WHERE seen_at < ?').bind(now - SUGGESTED_FOR_MS),
  ])
  // Who is waiting on a wallet decides how often it's read, which is also what keeps CoinGecko
  // credits in check: a crewmate someone gets pushes about every run, and 15 minutes ahead of the
  // queue; a scout someone gets pushes about every run; anyone else (Seeker League athletes, crews
  // with pushes off) every 30 minutes. A scout row counts only while its crew has a real member.
  const wallets = (
    await env.DB.prepare(
      `SELECT w.wallet FROM (
         SELECT m.wallet,
           CASE WHEN NOT EXISTS (SELECT 1 FROM crew_members m2 JOIN push_tokens p ON p.wallet = m2.wallet
               WHERE m2.crew_id = m.crew_id AND m2.scouted_by IS NULL AND m2.wallet != m.wallet) THEN 0
             WHEN m.scouted_by IS NULL THEN 2 ELSE 1 END AS watched,
           -- A crew with a verified Seeker in it (or the demo crew) is served before guest-only ones.
           (EXISTS (SELECT 1 FROM crew_members v JOIN athletes a ON a.wallet = v.wallet
               WHERE v.crew_id = m.crew_id AND v.scouted_by IS NULL AND a.sgt_mint IS NOT NULL)
             OR EXISTS (SELECT 1 FROM crews k WHERE k.id = m.crew_id AND k.is_demo = 1)) AS trusted
         FROM crew_members m
         WHERE ${liveRow('m')} AND (m.scouted_by IS NULL
           OR EXISTS (SELECT 1 FROM crew_members r WHERE r.crew_id = m.crew_id AND r.scouted_by IS NULL))
         UNION ALL SELECT wallet, 0, 1 FROM athletes WHERE sgt_mint IS NOT NULL
         -- A trader someone tailed lately is watched too: their sell is that person's exit alert, a
         -- push for 30 days, and the Feed's banner for the first three days whether or not pushes are on.
         UNION ALL SELECT t.wallet, 1, 1 FROM tails tl JOIN trades t ON t.id = tl.trade_id
           WHERE tl.created_at > ? AND t.side = 'buy' AND tl.exit_alerted_at IS NULL
             AND (tl.created_at > ? OR EXISTS (SELECT 1 FROM push_tokens p WHERE p.wallet = tl.wallet))) w
       LEFT JOIN wallet_sync s ON s.wallet = w.wallet
       GROUP BY w.wallet
       HAVING MAX(w.watched) > 0 OR COALESCE(MAX(s.synced_at), 0) < ?
       ORDER BY MAX(w.trusted) DESC, COALESCE(MAX(s.synced_at), 0) - (MAX(w.watched) = 2) * ? LIMIT ?`,
    )
      .bind(
        now - EXIT_ALERT_DAYS * 86_400_000,
        now - BANNER_WATCH_DAYS * 86_400_000,
        now - IDLE_SYNC_MS,
        WATCHED_HEAD_START_MS,
        cronSyncWallets(env),
      )
      .all<{ wallet: string }>()
  ).results.map((r) => r.wallet)

  let newTrades = 0
  let failed = 0
  let outOfSubrequests = false
  // Outbound calls are counted, not guessed: a batch starts only while its worst case still fits.
  const calls = countFetches()
  let i = 0
  try {
    // Batches shrink as the allowance runs down, so quiet wallets (a call or two each) fill the run.
    for (let size = BATCH; i < wallets.length && !outOfSubrequests; i += size) {
      size = Math.min(BATCH, Math.floor((RUN_CALLS - calls.used) / CALLS_PER_WALLET))
      if (size < 1) break
      const batch = wallets.slice(i, i + size)
      const results = await Promise.allSettled(
        batch.map(async (w) => {
          const fresh = await syncWallet(env, w)
          newTrades += fresh.length
          await notifyCrewmates(env, w, fresh)
          // No new sale took this run's balance checks: one owed from an earlier sale may have them.
          if (!fresh.some((t) => t.side === 'sell')) await retryExitAlerts(env, w)
        }),
      )
      results.forEach((r, j) => {
        if (r.status !== 'rejected') return
        failed++
        // The run's outbound-call allowance is spent: the rest wait for the next run, stalest first.
        if (/subrequest/i.test(String(r.reason))) outOfSubrequests = true
        console.error('sync failed', batch[j], String(r.reason))
      })
    }
  } finally {
    calls.stop()
  }
  const tried = Math.min(i, wallets.length)
  console.log(`cron: ${tried - failed}/${wallets.length} wallets synced, ${newTrades} new trades, ${calls.used} calls`)
}
