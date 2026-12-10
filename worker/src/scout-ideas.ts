import type { CoinGecko, PoolTrade, TrendingToken, WalletPnlAttributes } from './coingecko'
import type { Env } from './env'
import { isOffensive } from './moderation'
import { TtlCache } from './ttl-cache'

/** A wallet's closed positions, from CoinGecko's wallet PnL. */
export interface TrackRecord {
  realizedUsd: number
  /** Profit or loss on what they still hold, at today's prices. */
  unrealizedUsd: number
  /** Every token the wallet has traded. */
  tokens: number
  /**
   * Tokens sold at a profit, out of `closed` tokens sold at all. Only when CoinGecko listed every
   * token the wallet traded: its list is sorted by profit, so a partial one would flatter them.
   */
  wins: number | null
  closed: number | null
}

export interface ScoutIdea {
  wallet: string
  /** A nickname to scout them under, e.g. "Quiet Falcon": the token they bought is in `reason`. */
  label: string
  /** Why they're suggested, in a line. */
  reason: string
  netUsd: number
  record: TrackRecord | null
}

/** More trades than this in one pool's sample looks like a bot or a market maker, not a trader to follow. */
const MAX_TRADES_PER_WALLET = 6
/**
 * A person trades dozens of tokens; routers, market makers and sniping bots trade tens of
 * thousands. Past this, a wallet isn't someone to follow.
 */
const MAX_TOKENS = 200
/** Sold tokens needed before a hit rate means anything. */
const MIN_CLOSED = 5
/** Net buys under this are noise, not conviction. */
const MIN_NET_USD = 1000

function dollars(v: number) {
  return '$' + Math.round(v).toLocaleString('en-US')
}

/**
 * The biggest net buyers in today's trending pools: wallets putting real money into what the chain
 * is trading, from CoinGecko's pool trades. `recent` is each pool's latest trades of any size, to
 * spot bots that trade small and often; `big` is its trades of $1k and up, for conviction. Bots,
 * flippers (sold as much as they bought) and anything already a Tailgate account are left out.
 */
export function pickIdeas(
  pools: { token: TrendingToken; big: PoolTrade[]; recent: PoolTrade[] }[],
  exclude: Set<string>,
  limit = 5,
): ScoutIdea[] {
  const best = new Map<string, ScoutIdea>()
  for (const { token, big, recent } of pools) {
    const symbol = token.symbol ?? token.name ?? 'this token'
    if (isOffensive(symbol, token.name ?? '')) continue
    const busy = new Map<string, number>()
    for (const t of recent) busy.set(t.wallet, (busy.get(t.wallet) ?? 0) + 1)
    const per = new Map<string, { net: number; n: number }>()
    for (const t of big) {
      const w = per.get(t.wallet) ?? { net: 0, n: 0 }
      w.n += 1
      w.net += t.side === 'buy' ? t.volumeUsd : -t.volumeUsd
      per.set(t.wallet, w)
    }
    for (const [wallet, w] of per) {
      if (exclude.has(wallet) || w.net < MIN_NET_USD) continue
      if (w.n > MAX_TRADES_PER_WALLET || (busy.get(wallet) ?? 0) > MAX_TRADES_PER_WALLET) continue
      if ((best.get(wallet)?.netUsd ?? 0) >= w.net) continue
      best.set(wallet, {
        wallet,
        label: '',
        reason: `Net bought ${dollars(w.net)} of ${symbol} today`,
        netUsd: w.net,
        record: null,
      })
    }
  }
  const picked = [...best.values()].sort((a, b) => b.netUsd - a.netUsd).slice(0, limit)
  // A handle a person remembers: the same for a wallet every day, unless its initials clash.
  return withHandles(picked)
}

/**
 * Jersey initials, exactly as the app letters them (components.tsx initialsOf): "Demo trader A"
 * is A, "Sunday Degen" is SD, a lone "Bobby" is BO, and a .skr name drops its suffix.
 */
export function initialsOf(name: string) {
  const words = name
    .replace(/\.skr$/i, '')
    .split(/[\s._-]+/)
    .filter(Boolean)
  const last = words[words.length - 1] ?? ''
  if (words.length > 1 && last.length <= 2) return last.toUpperCase()
  if (words.length === 1) return last.slice(0, 2).toUpperCase()
  return words
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
}

/** A label Tailgate made up for a suggestion before handles: "TWO buyer 5pHe" for wallet 5pHe…. */
export function isAutoLabel(label: string, wallet: string) {
  const m = /^\S{1,12} buyer (\S{4})$/.exec(label)
  return !!m && wallet.startsWith(m[1]!)
}

/**
 * Renames scouts still under a made-up "X buyer abcd" label to a handle, unique among the
 * jerseys in their crew. Only Tailgate's own generated labels are touched, never one a person
 * typed. Cheap once done: the LIKE finds nothing.
 */
export async function relabelAutoScouts(db: D1Database) {
  const rows = (
    await db
      .prepare("SELECT crew_id, wallet, label FROM crew_members WHERE scouted_by IS NOT NULL AND label LIKE '% buyer ____'")
      .all<{ crew_id: string; wallet: string; label: string }>()
  ).results.filter((r) => isAutoLabel(r.label, r.wallet))
  const updates: D1PreparedStatement[] = []
  for (const crewId of new Set(rows.map((r) => r.crew_id))) {
    const names = (
      await db
        .prepare(
          `SELECT m.wallet, COALESCE(m.label, a.skr_name) AS name FROM crew_members m
           LEFT JOIN athletes a ON a.wallet = m.wallet WHERE m.crew_id = ?`,
        )
        .bind(crewId)
        .all<{ wallet: string; name: string | null }>()
    ).results
    const auto = rows.filter((r) => r.crew_id === crewId)
    const taken = new Set(names.filter((n) => n.name && !auto.some((a) => a.wallet === n.wallet)).map((n) => initialsOf(n.name!)))
    for (const r of auto)
      updates.push(
        db
          .prepare('UPDATE crew_members SET label = ? WHERE crew_id = ? AND wallet = ? AND label = ?')
          .bind(scoutHandle(r.wallet, taken), crewId, r.wallet, r.label),
      )
  }
  if (updates.length) await db.batch(updates)
  return updates.length
}

/**
 * Each idea under its own handle, with initials that clash neither with each other nor with
 * `taken` (e.g. the scouts already in the viewer's crews). A wallet keeps its usual handle
 * whenever that's free.
 */
export function withHandles<T extends { wallet: string; label: string }>(ideas: T[], taken = new Set<string>()) {
  const used = new Set(taken)
  return ideas.map((idea) => ({ ...idea, label: scoutHandle(idea.wallet, used) }))
}

// Every adjective and every noun starts with its own letter, so each handle's initials
// (what its jersey shows) tell it apart from the rest.
const ADJECTIVES = [
  'Bold',
  'Cool',
  'Dawn',
  'Early',
  'Fast',
  'Gold',
  'Hot',
  'Iron',
  'Jade',
  'Keen',
  'Lucky',
  'Night',
  'Quiet',
  'Red',
  'Steady',
  'True',
]
const NOUNS = [
  'Anchor',
  'Bishop',
  'Comet',
  'Drifter',
  'Eagle',
  'Falcon',
  'Gambit',
  'Hunter',
  'Lynx',
  'Maverick',
  'Nomad',
  'Otter',
  'Pilot',
  'Raven',
  'Striker',
  'Whale',
]

/**
 * "Quiet Falcon": a scouting handle from the wallet's address, the same every time, skipping
 * any whose initials are in `taken` (and adding its own).
 */
export function scoutHandle(wallet: string, taken = new Set<string>()) {
  let h = 2166136261
  for (const c of wallet) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const combos = ADJECTIVES.length * NOUNS.length
  for (let i = 0; i < combos; i++) {
    const n = (h + i * 17) % combos
    const adjective = ADJECTIVES[n % ADJECTIVES.length]!
    const noun = NOUNS[Math.floor(n / ADJECTIVES.length)]!
    const initials = adjective[0]! + noun[0]!
    if (taken.has(initials)) continue
    taken.add(initials)
    return `${adjective} ${noun}`
  }
  return `Scout ${wallet.slice(0, 4)}`
}

/** Realized profit and hit rate over the tokens a wallet has sold. Null when it has sold nothing. */
export function trackRecord(pnl: WalletPnlAttributes): TrackRecord | null {
  const closed = pnl.token_stats.filter((t) => Number(t.total_sell_usd) > 0 && t.realized_pnl_usd != null)
  if (!closed.length) return null
  const listed = pnl.token_stats.length
  const total = Number(pnl.total_tokens)
  const tokens = Number.isFinite(total) ? Math.max(total, listed) : listed
  const complete = Number.isFinite(total) && listed >= total
  // CoinGecko lists the most profitable tokens first: summing a partial list would flatter them.
  if (pnl.total_realized_pnl_usd == null && !complete) return null
  const realizedUsd = Number(pnl.total_realized_pnl_usd ?? closed.reduce((s, t) => s + Number(t.realized_pnl_usd), 0))
  if (!Number.isFinite(realizedUsd)) return null
  const unrealized = Number(pnl.total_unrealized_pnl_usd ?? 0)
  return {
    realizedUsd,
    unrealizedUsd: Number.isFinite(unrealized) ? unrealized : 0,
    tokens,
    wins: complete ? closed.filter((t) => Number(t.realized_pnl_usd) > 0).length : null,
    closed: complete ? closed.length : null,
  }
}

/** Someone worth following: in profit, trading like a person, and (when we can tell) winning more often than not. */
function isWinner(r: TrackRecord | null): r is TrackRecord {
  // Up overall, open positions included: banked wins sitting on bigger paper losses don't count.
  if (!r || r.realizedUsd <= 0 || r.realizedUsd + r.unrealizedUsd <= 0 || !(r.tokens <= MAX_TOKENS)) return false
  // One lucky exit isn't a record: a known hit rate needs five sold tokens behind it.
  if (r.closed != null && r.closed < MIN_CLOSED) return false
  return r.wins == null || r.closed == null || r.wins * 2 > r.closed
}

/**
 * Keeps the candidates with a winning record (realized profit, a person's number of tokens, and
 * more winners than losers among the tokens they've sold, when that's known), best record first. If CoinGecko's wallet PnL can't be reached at all,
 * the candidates come back as they were, without records, rather than nothing.
 */
export function rankByRecord(candidates: ScoutIdea[], records: (TrackRecord | null | undefined)[], limit = 5) {
  if (records.every((r) => r === undefined)) return candidates.slice(0, limit)
  return candidates
    .map((c, i) => ({ ...c, record: records[i] ?? null }))
    .filter((c) => isWinner(c.record))
    .map((c) => ({ ...c, label: `${tier(c.record!)} ${c.wallet.slice(0, 4)}` }))
    .sort((a, b) => total(b.record!) - total(a.record!))
    .slice(0, limit)
}

function total(r: TrackRecord) {
  return r.realizedUsd + r.unrealizedUsd
}

/**
 * A name that says why you'd follow them, not which token they happened to buy today: it stays
 * true when they trade something else tomorrow. "Whale 5pHe" is up $100k+ overall.
 */
export function tier(r: TrackRecord) {
  const t = total(r)
  return t >= 100_000 ? 'Whale' : t >= 25_000 ? 'Shark' : 'Sharp'
}

const cache = new TtlCache<Promise<unknown>>(4)

/** For tests: forget the cached list. */
export function clearScoutIdeas() {
  cache.clear()
}

/** Ideas from the top three trending pools, the same for everyone for five minutes. */
export function scoutIdeas(env: Env, cg: CoinGecko) {
  return cache.wrap('ideas', 300_000, () => loadIdeas(env, cg))
}

async function loadIdeas(env: Env, cg: CoinGecko): Promise<ScoutIdea[]> {
  // A failure throws, and wrap() doesn't cache failures: one CoinGecko blip mustn't blank the list for five minutes.
  const trending = await cg.trendingTokens(3)
  if (!trending.length) throw new Error('no trending pools')
  const pools = await Promise.all(
    trending.map(async (token) => {
      const [big, recent] = await Promise.all([
        cg.poolTrades(token.poolAddress, MIN_NET_USD).catch(() => []),
        cg.poolTrades(token.poolAddress, 0).catch(() => []),
      ])
      return { token, big, recent }
    }),
  )
  if (pools.every((p) => !p.big.length)) throw new Error('no pool trades')
  const wallets = [...new Set(pools.flatMap((p) => p.big.map((t) => t.wallet)))]
  // Tailgate athletes choose who sees them: never suggested, whatever they bought.
  const athletes = new Set<string>()
  for (let i = 0; i < wallets.length; i += 90) {
    const group = wallets.slice(i, i + 90)
    const rows = await env.DB.prepare(`SELECT wallet FROM athletes WHERE wallet IN (${group.map(() => '?').join(',')})`)
      .bind(...group)
      .all<{ wallet: string }>()
    for (const r of rows.results) athletes.add(r.wallet)
  }
  const candidates = pickIdeas(pools, athletes, 8)
  // undefined: the lookup failed; null: it worked and they've closed nothing.
  const records = await Promise.all(
    candidates.map((c) =>
      cg
        .walletPnl(c.wallet)
        .then((r) => trackRecord(r.data.attributes))
        .catch(() => undefined),
    ),
  )
  const ideas = rankByRecord(candidates, records)
  // Remembered for a day, in D1 rather than this isolate's memory, so a suggestion someone tapped
  // still opens its card after the list moves on or the request lands on another isolate.
  if (ideas.length)
    await env.DB.batch(
      ideas.map((i) =>
        env.DB.prepare(
          'INSERT INTO suggested_wallets (wallet, seen_at) VALUES (?, ?) ON CONFLICT (wallet) DO UPDATE SET seen_at = excluded.seen_at',
        ).bind(i.wallet, Date.now()),
      ),
    )
  return ideas
}

/** How long a suggested wallet's card stays open to anyone. */
export const SUGGESTED_FOR_MS = 24 * 3600_000
