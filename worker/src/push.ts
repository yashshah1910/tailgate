import type { Env } from './env'
import { syncWallet } from './sync'
import type { Trade } from './trades'

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send'
const NOTIFY_WINDOW_MS = 30 * 60_000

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

async function sendPushes(
  messages: { to: string; title: string; body: string; data: Record<string, unknown>; channelId?: string }[],
) {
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
  const who = await env.DB.prepare(
    `SELECT COALESCE(a.skr_name, (SELECT label FROM crew_members WHERE wallet = ?1 AND label IS NOT NULL LIMIT 1)) AS name,
       COALESCE(a.show_amounts, 1) AS show_amounts
     FROM (SELECT ?1 AS wallet) w LEFT JOIN athletes a ON a.wallet = w.wallet`,
  )
    .bind(wallet)
    .first<{ name: string | null; show_amounts: number }>()
  const name = who?.name ?? shortWallet(wallet)
  const recipients = (
    await env.DB.prepare(
      `SELECT DISTINCT p.token, m2.crew_id FROM crew_members m1
       JOIN crew_members m2 ON m2.crew_id = m1.crew_id AND m2.wallet != m1.wallet
       JOIN push_tokens p ON p.wallet = m2.wallet
       WHERE m1.wallet = ?`,
    )
      .bind(wallet)
      .all<{ token: string; crew_id: string }>()
  ).results
  if (!recipients.length) return
  const messages = []
  for (const t of recent.slice(0, 3)) {
    const sym = await env.DB.prepare('SELECT symbol FROM tokens WHERE address = ?').bind(t.tokenAddress).first<{ symbol: string | null }>()
    const headline = tradeHeadline(name, t, sym?.symbol ?? shortWallet(t.tokenAddress), who?.show_amounts !== 0)
    for (const r of recipients) {
      messages.push({
        to: r.token,
        title: headline,
        body: 'Tap to see the chart, or tail it.',
        // The Android channel the app creates; users can mute it on its own.
        channelId: 'crew-trades',
        data: { crewId: r.crew_id, tradeId: t.id, token: t.tokenAddress, side: t.side },
      })
    }
  }
  await sendPushes(messages)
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
      `SELECT wallet FROM (SELECT wallet FROM crew_members UNION SELECT wallet FROM athletes WHERE sgt_mint IS NOT NULL) w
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
