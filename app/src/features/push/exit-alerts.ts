/**
 * Which "they sold" alerts this phone still owes you, worked out from /tails/mine. Pure, so the
 * background check and the tests share it; posting and storage live in exit-watch.ts.
 */
import { EXIT_NEWS_MS, openExits } from '@/features/tail/tail-rules'
import type { MyTails } from '@/features/tail/tail-report'
import { formatPct, shortAddress } from '@/features/ui/format'

export interface ExitAlert {
  /** Once per exit: a trader selling the same buy again isn't news twice. */
  key: string
  title: string
  body: string
  /** What routeForNotification reads when it's tapped. */
  data: Record<string, string | number>
}

/**
 * Every exit that's news right now: a trader you tailed sold while you still hold (one per
 * token, as on the Feed), and traders you practised tailing who sold, within the last three days.
 * `realTails: false` leaves out the first kind, when the server already pushes them.
 */
export function exitAlerts(
  tails: MyTails,
  done: ReadonlyMap<string, number>,
  now = Date.now(),
  realTails = true,
): ExitAlert[] {
  const alerts: ExitAlert[] = []
  if (realTails)
    for (const t of openExits(tails.items, now, EXIT_NEWS_MS, done)) {
      const who = t.leader.name ?? shortAddress(t.leader.wallet)
      const what = t.token.symbol ?? 'it'
      alerts.push({
        body: `You tailed their buy and still hold ${what}. Tap to sell too, or keep holding.`,
        data: {
          exit: 1,
          side: 'sell',
          token: t.token.address,
          ...(t.leaderSellId ? { tradeId: t.leaderSellId } : {}),
          ...(t.leaderSoldAt ? { at: t.leaderSoldAt } : {}),
        },
        key: `tail:${t.tradeId}:${t.leaderSoldAt}`,
        title: `${who} sold ${what}`,
      })
    }
  for (const p of tails.practice?.items ?? []) {
    if (p.leaderSoldAt == null || now - p.leaderSoldAt >= EXIT_NEWS_MS) continue
    const who = p.leader.name ?? shortAddress(p.leader.wallet)
    const what = p.token.symbol ?? 'it'
    const result = p.resultPct == null ? '' : ` Your practice copy ended ${formatPct(p.resultPct)}.`
    alerts.push({
      body: `The buy you practised copying is closed at their sale.${result}`,
      data: { token: p.token.address },
      key: `practice:${p.tradeId}:${p.leaderSoldAt}`,
      title: `${who} sold ${what}`,
    })
  }
  return alerts
}

/** The alerts not yet shown, and the full list of keys to remember (newest 200). */
export function unseenAlerts(alerts: ExitAlert[], seen: readonly string[]) {
  const known = new Set(seen)
  const fresh = alerts.filter((a) => !known.has(a.key))
  const remember = [...fresh.map((a) => a.key), ...seen].slice(0, 200)
  return { fresh, remember }
}
