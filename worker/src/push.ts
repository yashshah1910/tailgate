import { liveRow } from './live-rows'
import type { Env } from './env'
import { syncWallet } from './sync'
import type { Trade } from './trades'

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

/** Notifies crewmates about trades made in the last 30 minutes. */
export async function notifyCrewmates(env: Env, wallet: string, trades: Trade[]) {
  const recent = trades.filter((t) => !t.isAnomalous && Date.now() - t.blockTs < NOTIFY_WINDOW_MS)
  if (!recent.length) return
  const who = await env.DB.prepare('SELECT skr_name, sgt_mint, show_amounts FROM athletes WHERE wallet = ?')
    .bind(wallet)
    .first<{ skr_name: string | null; sgt_mint: string | null; show_amounts: number }>()
  // One row per device, even when the two share several crews: nobody gets the same push twice.
  // Only real members are told; the trader's own row in that crew (member or scout, and its
  // nickname) decides how they're named and whether dollars show.
  const recipients = (
    await env.DB.prepare(
      `SELECT p.token, p.scout_pushed_at, MIN(m2.crew_id) AS crew_id, m1.label, m1.scouted_by FROM crew_members m1
       JOIN crew_members m2 ON m2.crew_id = m1.crew_id AND m2.wallet != m1.wallet AND m2.scouted_by IS NULL
       JOIN push_tokens p ON p.wallet = m2.wallet
       WHERE m1.wallet = ? AND ${liveRow('m1')}
       GROUP BY p.token`,
    )
      .bind(wallet)
      .all<{ token: string; scout_pushed_at: number; crew_id: string; label: string | null; scouted_by: string | null }>()
  ).results
    // A scout is someone you watch, not a friend: only their big buys, and not more than one
    // scout push per device every 15 minutes, so ten busy scouts can't bury the phone.
    .filter((r) => r.scouted_by == null || Date.now() - r.scout_pushed_at >= SCOUT_PUSH_GAP_MS)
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
  const titleFor = (r: { label: string | null; scouted_by: string | null }) =>
    digestHeadline(
      who?.skr_name ?? r.label ?? shortWallet(wallet),
      r.scouted_by != null ? bigBuys : listed,
      // A wallet with no Tailgate account is public on chain; an athlete's choice holds, and an
      // athlete followed as a scout is shown in percentages, as on the public board.
      who ? who.show_amounts !== 0 && r.scouted_by == null : true,
    )
  const due = recipients.filter((r) => r.scouted_by == null || bigBuys.length > 0)
  if (!due.length) return
  // One push per device per sync, however many trades: a busy trader can't flood their crew.
  await sendPushes(
    due.map((r) => ({
      to: r.token,
      title: titleFor(r),
      body: recent.length === 1 ? 'Tap to see the chart, or tail it.' : 'Tap to see the latest, or open your feed.',
      // The Android channel the app creates; users can mute it on its own.
      channelId: 'crew-trades',
      data: { crewId: r.crew_id, tradeId: latest.id, token: latest.tokenAddress, side: latest.side },
    })),
  )
  const scoutTokens = due.filter((r) => r.scouted_by != null).map((r) => r.token)
  for (let i = 0; i < scoutTokens.length; i += 90) {
    const group = scoutTokens.slice(i, i + 90)
    await env.DB.prepare(`UPDATE push_tokens SET scout_pushed_at = ? WHERE token IN (${group.map(() => '?').join(',')})`)
      .bind(Date.now(), ...group)
      .run()
  }
}

/** Every 5 minutes: refresh crew members and verified athletes, then push new trades. */
export async function runScheduledSync(env: Env) {
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('DELETE FROM siws_nonces WHERE expires_at < ?').bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
  ])
  const wallets = (
    await env.DB.prepare(
      `SELECT wallet FROM (SELECT m.wallet FROM crew_members m WHERE ${liveRow('m')}
         UNION SELECT wallet FROM athletes WHERE sgt_mint IS NOT NULL) w
       LEFT JOIN wallet_sync s USING (wallet) ORDER BY COALESCE(s.synced_at, 0) LIMIT 60`,
    ).all<{ wallet: string }>()
  ).results.map((r) => r.wallet)

  let newTrades = 0
  let failed = 0
  for (let i = 0; i < wallets.length; i += 6) {
    const batch = wallets.slice(i, i + 6)
    const results = await Promise.allSettled(
      batch.map(async (w) => {
        const fresh = await syncWallet(env, w)
        newTrades += fresh.length
        await notifyCrewmates(env, w, fresh)
      }),
    )
    results.forEach((r, j) => {
      if (r.status !== 'rejected') return
      failed++
      console.error('sync failed', batch[j], String(r.reason))
    })
  }
  console.log(`cron: ${wallets.length - failed}/${wallets.length} wallets synced, ${newTrades} new trades`)
}
