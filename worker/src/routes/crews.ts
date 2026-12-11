import { normalizeSkrName, resolveSkrDomain } from '@solana-mobile/skr-domain'
import { createSolanaRpc } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { CoinGecko } from '../coingecko'
import { liveRow } from '../live-rows'
import { rateLimit } from '../rate-limit'
import { initialsOf, scoutIdeas, withHandles } from '../scout-ideas'
import { isOffensive } from '../moderation'
import { notifyCrewmates } from '../push'
import { publicScore, rankScores, scoreWeek, tradesByWallet, weekRange, RANK_RULES, type WeeklyScore } from '../scoring'
import { requireSession, type AppEnv } from '../session'
import { FRESH_MS, rowToTrade, syncWallet, type TradeRow } from '../sync'
import { changeSinceTrade } from '../trades'
import { TtlCache } from '../ttl-cache'
import { chainHoldings, exitsOf } from '../exits'

export const crews = new Hono<AppEnv>()
crews.use('*', requireSession)

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function inviteCode() {
  return [...crypto.getRandomValues(new Uint8Array(6))].map((b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('')
}

interface MemberRow {
  wallet: string
  label: string | null
  scouted_by: string | null
  skr_name: string | null
  sgt_mint: string | null
  show_amounts: number | null
  /** 1 when the wallet has signed in to Tailgate. */
  is_athlete: number
  /** 0 for a quiet scout row (see liveRow): listed, but its trades and profile never show. */
  live: number
}

async function loadCrew(c: { env: AppEnv['Bindings'] }, crewId: string, wallet: string) {
  const crew = await c.env.DB.prepare('SELECT id, name, invite_code, is_demo, created_by FROM crews WHERE id = ?')
    .bind(crewId)
    .first<{ id: string; name: string; invite_code: string; is_demo: number; created_by: string }>()
  if (!crew) throw new HTTPException(404, { message: 'Crew not found.' })
  const members = (
    await c.env.DB.prepare(
      `SELECT m.wallet, m.label, m.scouted_by, a.skr_name, a.sgt_mint, a.show_amounts, a.wallet IS NOT NULL AS is_athlete,
         ${liveRow('m')} AS live
       FROM crew_members m LEFT JOIN athletes a ON a.wallet = m.wallet
       WHERE m.crew_id = ? ORDER BY m.joined_at`,
    )
      .bind(crewId)
      .all<MemberRow>()
  ).results
  // A scout row is the crew watching that wallet, not that wallet joining: it never lets them in.
  const isMember = members.some((m) => m.wallet === wallet && m.scouted_by == null)
  if (!isMember && crew.is_demo !== 1) throw new HTTPException(403, { message: 'Join this crew to see it.' })
  return { crew, members, isMember }
}

function memberView(m: MemberRow, viewer?: string) {
  const isScout = m.scouted_by != null
  // A quiet row shows only what the crew gave it: its nickname. No .skr name or Seeker badge.
  const quiet = m.live !== 1
  return {
    wallet: m.wallet,
    name: (quiet ? null : m.skr_name) ?? m.label ?? null,
    verified: !quiet && m.sgt_mint != null,
    isDemoWallet: !isScout && m.label != null && m.sgt_mint == null && m.skr_name == null,
    isScout,
    scoutedByYou: isScout && m.scouted_by === viewer,
  }
}

/**
 * Dollar amounts stay off for an athlete who hides them, and for any Tailgate athlete followed as
 * a scout: they agreed to a public board in percentages, not to strangers seeing their sizes.
 */
function amountsHidden(m: MemberRow, viewer: string) {
  if (m.wallet === viewer) return false
  // A quiet row looks like any public wallet's (see liveRow): hiding would single it out.
  if (m.live !== 1) return false
  return m.show_amounts === 0 || (m.scouted_by != null && m.is_athlete === 1)
}

/** Scouts one crew can watch: enough for a shortlist of traders, few enough to sync every few minutes. */
export const MAX_SCOUTS = 10

/**
 * Crews one wallet can be in. Each brings up to 10 scouts the cron reads, and wallets are free to
 * make: without a cap one script could fill the cron's queue and leave real crews' feeds stale.
 */
export const MAX_CREWS = 10

async function assertRoomForCrew(db: D1Database, wallet: string) {
  const mine = await db
    .prepare('SELECT COUNT(*) AS n FROM crew_members WHERE wallet = ? AND scouted_by IS NULL')
    .bind(wallet)
    .first<{ n: number }>()
  if ((mine?.n ?? 0) >= MAX_CREWS)
    throw new HTTPException(409, { message: `You're in ${MAX_CREWS} crews, the most there's room for. Leave one to join another.` })
}

const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/** A wallet address, or the owner of a .skr name. Null when neither resolves. */
async function scoutTarget(env: AppEnv['Bindings'], input: string) {
  const raw = input.trim()
  if (BASE58_ADDRESS.test(raw)) return { wallet: raw, name: null }
  let name: string
  try {
    name = normalizeSkrName(raw.endsWith('.skr') ? raw : `${raw}.skr`)
  } catch {
    return null
  }
  const domain = await resolveSkrDomain(createSolanaRpc(env.SOLANA_RPC_URL), name).catch(() => null)
  const label = name.endsWith('.skr') ? name : `${name}.skr`
  return domain ? { wallet: String(domain.owner), name: label } : null
}

/** Feed and league queries bind every member's wallet; D1 allows 100 parameters per query. */
export const MAX_CREW_MEMBERS = 50

/** How long a request waits for fresh trades before answering from what D1 already has. */
const SYNC_BUDGET_MS = 1500

/**
 * Wallets one request syncs at most. Each can take up to ten outbound calls (three trade pages,
 * a page of older trades, token names, balance checks for exits, pushes), and a request on the
 * Workers Free plan gets 50, the feed's own price call and balance checks included: the rest
 * are left to the cron.
 */
export const REQUEST_SYNCS = 4

/** Of these wallets, the ones not synced in the last two minutes, stalest (or never synced) first. */
async function stalest(db: D1Database, wallets: string[], { freshMs = FRESH_MS, most = REQUEST_SYNCS } = {}) {
  const unique = [...new Set(wallets)]
  if (!unique.length) return []
  const synced = new Map<string, number>()
  for (let i = 0; i < unique.length; i += 90) {
    const ids = unique.slice(i, i + 90)
    const { results } = await db
      .prepare(`SELECT wallet, synced_at FROM wallet_sync WHERE wallet IN (${ids.map(() => '?').join(',')})`)
      .bind(...ids)
      .all<{ wallet: string; synced_at: number }>()
    for (const r of results) synced.set(r.wallet, r.synced_at)
  }
  const now = Date.now()
  return unique
    .filter((w) => now - (synced.get(w) ?? 0) >= freshMs)
    .sort((a, b) => (synced.get(a) ?? 0) - (synced.get(b) ?? 0))
    .slice(0, most)
}

/**
 * Refresh members whose trades are older than 2 minutes. The sync keeps running after the
 * response (waitUntil), so a slow CoinGecko call costs at most SYNC_BUDGET_MS of latency.
 * Failures leave the cached feed in place.
 */
export async function syncMembers(
  c: { env: AppEnv['Bindings']; executionCtx: { waitUntil(p: Promise<unknown>): void } },
  wallets: string[],
  pace?: { freshMs?: number; most?: number },
) {
  const due = await stalest(c.env.DB, wallets, pace)
  // Trades first seen here are announced too; otherwise the cron would treat them as old news.
  const work = Promise.allSettled(
    due.map(async (w) => {
      const fresh = await syncWallet(c.env, w)
      await notifyCrewmates(c.env, w, fresh)
      return fresh.length
    }),
  )
  c.executionCtx.waitUntil(work)
  const done = await Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), SYNC_BUDGET_MS))])
  // Whether anything new may have come in: still running counts as maybe.
  return done == null || done.some((r) => r.status === 'fulfilled' && r.value > 0)
}

crews.get('/', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.is_demo, (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id) AS members,
       (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id AND scouted_by IS NOT NULL) AS scouts,
       EXISTS (SELECT 1 FROM crew_members WHERE crew_id = c.id AND wallet = ? AND scouted_by IS NULL) AS joined
     FROM crews c
     WHERE c.is_demo = 1 OR c.id IN (SELECT crew_id FROM crew_members WHERE wallet = ? AND scouted_by IS NULL)
     ORDER BY c.is_demo, c.created_at DESC`,
  )
    .bind(c.var.wallet, c.var.wallet)
    .all<{ id: string; name: string; is_demo: number; members: number; scouts: number; joined: number }>()
  return c.json(
    rows.results.map((r) => ({
      id: r.id,
      name: r.name,
      isDemo: r.is_demo === 1,
      members: r.members - r.scouts,
      scouts: r.scouts,
      joined: r.joined === 1,
    })),
  )
})

crews.post('/', async (c) => {
  const { name } = await c.req.json<{ name?: string }>()
  const clean = (name ?? '').trim().slice(0, 40)
  if (!clean) throw new HTTPException(400, { message: 'Give your crew a name.' })
  // The name shows on the public invite page and its link preview.
  if (isOffensive(clean)) throw new HTTPException(400, { message: 'That name has a slur in it. Pick another.' })
  await assertRoomForCrew(c.env.DB, c.var.wallet)
  const id = crypto.randomUUID()
  const code = inviteCode()
  const now = Date.now()
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO crews (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)').bind(
      id,
      clean,
      code,
      c.var.wallet,
      now,
    ),
    c.env.DB.prepare('INSERT INTO crew_members (crew_id, wallet, joined_at) VALUES (?, ?, ?)').bind(id, c.var.wallet, now),
  ])
  return c.json({ id, name: clean, inviteCode: code }, 201)
})

/** What an invite code leads to, so the app can show the crew before you join it. */
crews.get('/preview', async (c) => {
  const code = (c.req.query('code') ?? '').trim().toUpperCase()
  const crew = await c.env.DB.prepare(
    `SELECT c.id, c.name, (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id AND scouted_by IS NULL) AS members,
       (SELECT COUNT(*) FROM crew_members WHERE crew_id = c.id) AS rows,
       EXISTS (SELECT 1 FROM crew_members WHERE crew_id = c.id AND wallet = ? AND scouted_by IS NULL) AS joined,
       EXISTS (SELECT 1 FROM crew_members WHERE crew_id = c.id AND wallet = ?) AS has_row
     FROM crews c WHERE c.invite_code = ? AND c.is_demo = 0`,
  )
    .bind(c.var.wallet, c.var.wallet, code)
    .first<{ id: string; name: string; members: number; rows: number; joined: number; has_row: number }>()
  if (!crew) throw new HTTPException(404, { message: 'No crew with that invite code.' })
  return c.json({
    id: crew.id,
    name: crew.name,
    members: crew.members,
    joined: crew.joined === 1,
    // Someone the crew already scouts takes no new place by joining.
    full: crew.has_row !== 1 && crew.rows >= MAX_CREW_MEMBERS,
  })
})

crews.post('/join', async (c) => {
  const { code } = await c.req.json<{ code?: string }>()
  const crew = await c.env.DB.prepare('SELECT id, name FROM crews WHERE invite_code = ? AND is_demo = 0')
    .bind((code ?? '').trim().toUpperCase())
    .first<{ id: string; name: string }>()
  if (!crew) throw new HTTPException(404, { message: 'No crew with that invite code.' })
  const size = await c.env.DB.prepare('SELECT COUNT(*) AS n, MAX(wallet = ?) AS has_row FROM crew_members WHERE crew_id = ?')
    .bind(c.var.wallet, crew.id)
    .first<{ n: number; has_row: number | null }>()
  // Already a member, or a scout turning into one: no new place is taken.
  if (!size?.has_row && (size?.n ?? 0) >= MAX_CREW_MEMBERS)
    throw new HTTPException(409, { message: `This crew is full (${MAX_CREW_MEMBERS} athletes).` })
  // Already in it: rejoining takes no new place. A scout row turning into a membership does.
  const member = await c.env.DB.prepare('SELECT 1 FROM crew_members WHERE crew_id = ? AND wallet = ? AND scouted_by IS NULL')
    .bind(crew.id, c.var.wallet)
    .first()
  if (!member) await assertRoomForCrew(c.env.DB, c.var.wallet)
  // Joining with the code turns a scout row into a real membership: their name, their kudos.
  // The size is checked again in the same statement: two joins at once can't both take the last place.
  const joined = await c.env.DB.prepare(
    `INSERT INTO crew_members (crew_id, wallet, joined_at)
     SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM crew_members WHERE crew_id = ?1) < ?4
       OR EXISTS (SELECT 1 FROM crew_members WHERE crew_id = ?1 AND wallet = ?2)
     ON CONFLICT(crew_id, wallet) DO UPDATE SET scouted_by = NULL, label = NULL`,
  )
    .bind(crew.id, c.var.wallet, Date.now(), MAX_CREW_MEMBERS)
    .run()
  if (!joined.meta.changes) throw new HTTPException(409, { message: `This crew is full (${MAX_CREW_MEMBERS} athletes).` })
  return c.json(crew)
})

crews.post('/:id/leave', async (c) => {
  const id = c.req.param('id')
  const empty = `NOT EXISTS (SELECT 1 FROM crew_members WHERE crew_id = ? AND scouted_by IS NULL)`
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM crew_members WHERE crew_id = ? AND wallet = ?').bind(id, c.var.wallet),
    // The crew is run by whoever started it; if they go, the longest-standing member takes over.
    c.env.DB.prepare(
      `UPDATE crews SET created_by = (SELECT wallet FROM crew_members WHERE crew_id = crews.id AND scouted_by IS NULL
         ORDER BY joined_at, wallet LIMIT 1)
       WHERE id = ? AND created_by = ? AND is_demo = 0 AND NOT ${empty}`,
    ).bind(id, c.var.wallet, id),
    // The last one out closes it. Scouts are watched for the crew's members: with none left,
    // nobody is watching. And a fresh code nobody has means old links can't open an empty crew.
    c.env.DB.prepare(`DELETE FROM crew_members WHERE crew_id = ? AND scouted_by IS NOT NULL AND ${empty}`).bind(id, id),
    c.env.DB.prepare(`UPDATE crews SET invite_code = ? WHERE id = ? AND is_demo = 0 AND ${empty}`).bind(inviteCode(), id, id),
  ])
  return c.json({ ok: true })
})

/** Only the athlete who started a crew can change its code or remove people. */
async function loadOwnCrew(c: { env: AppEnv['Bindings']; var: { wallet: string } }, crewId: string) {
  const { crew } = await loadCrew(c, crewId, c.var.wallet)
  if (crew.is_demo === 1 || crew.created_by !== c.var.wallet)
    throw new HTTPException(403, { message: 'Only the athlete who started this crew can do that.' })
  return crew
}

async function newCode(env: AppEnv['Bindings'], crewId: string) {
  const code = inviteCode()
  await env.DB.prepare('UPDATE crews SET invite_code = ? WHERE id = ?').bind(code, crewId).run()
  return code
}

/** A fresh invite code: the old one, and every link carrying it, stops working. */
crews.post('/:id/code', async (c) => {
  const crew = await loadOwnCrew(c, c.req.param('id'))
  return c.json({ inviteCode: await newCode(c.env, crew.id) })
})

/** Removes someone from the crew, and changes the code so they can't walk back in with it. */
crews.delete('/:id/members/:wallet', async (c) => {
  const crew = await loadOwnCrew(c, c.req.param('id'))
  const wallet = c.req.param('wallet')
  if (wallet === c.var.wallet) throw new HTTPException(400, { message: 'To leave your own crew, use Leave crew.' })
  const gone = await c.env.DB.prepare('DELETE FROM crew_members WHERE crew_id = ? AND wallet = ? RETURNING scouted_by')
    .bind(crew.id, wallet)
    .first<{ scouted_by: string | null }>()
  if (!gone) throw new HTTPException(404, { message: "They aren't in this crew." })
  // A scout never had the code, so dropping one leaves the code everyone else holds alone.
  return c.json({ inviteCode: gone.scouted_by != null ? crew.invite_code : await newCode(c.env, crew.id) })
})

/** Wallets worth scouting, so the form never starts from a blank box: trending pools' big buyers. */
crews.get('/scout-ideas', async (c) => {
  const ideas = await scoutIdeas(c.env, new CoinGecko(c.env)).catch(() => [])
  // Everyone on the viewer's crews, by the name their jersey is lettered from.
  const rows = (
    await c.env.DB.prepare(
      `SELECT DISTINCT m.wallet, COALESCE(m.label, a.skr_name) AS name FROM crew_members m
       JOIN crew_members me ON me.crew_id = m.crew_id AND me.wallet = ?
       LEFT JOIN athletes a ON a.wallet = m.wallet`,
    )
      .bind(c.var.wallet)
      .all<{ wallet: string; name: string | null }>()
  ).results
  // A wallet you already scout keeps the name it has with you; the rest get handles whose
  // jerseys don't repeat anyone already on your crews.
  const saved = new Map(rows.filter((r) => r.name).map((r) => [r.wallet, r.name!]))
  const fresh = ideas.filter((i) => !saved.has(i.wallet))
  const taken = new Set(rows.filter((r) => r.name).map((r) => initialsOf(r.name!)))
  const named = new Map(withHandles(fresh, taken).map((i) => [i.wallet, i.label]))
  return c.json({ ideas: ideas.map((i) => ({ ...i, label: saved.get(i.wallet) ?? named.get(i.wallet) ?? i.label })) })
})

/**
 * Scout a public wallet: any member can add a trader the crew rates, by address or .skr name, with
 * no invite. Their trades join the feed and the table; they don't get a say in the crew.
 */
/**
 * Scouts added by guests (no Genesis Token, so free to make by the thousand) that get synced on
 * the spot, per day across everyone. Past it a guest's scout waits for the cron, which serves
 * crews with a verified Seeker first: a script can't spend CoinGecko credits real crews need.
 */
export const GUEST_SCOUT_SYNCS_PER_DAY = 300

crews.post('/:id/scouts', rateLimit('SCOUT_IP_LIMITER', { by: 'ip' }), rateLimit('AUTH_LIMITER'), async (c) => {
  const { crew, members, isMember } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  if (crew.is_demo === 1 || !isMember) throw new HTTPException(403, { message: 'Only crew members can scout for it.' })
  if (members.filter((m) => m.scouted_by != null).length >= MAX_SCOUTS)
    throw new HTTPException(409, { message: `A crew can scout ${MAX_SCOUTS} wallets. Drop one to add another.` })
  if (members.length >= MAX_CREW_MEMBERS) throw new HTTPException(409, { message: `This crew is full (${MAX_CREW_MEMBERS}).` })
  const body = await c.req.json<{ target?: string; label?: string }>()
  const nickname = (body.label ?? '').trim().slice(0, 24)
  if (isOffensive(nickname)) throw new HTTPException(400, { message: 'That nickname has a slur in it. Pick another.' })
  const target = await scoutTarget(c.env, body.target ?? '')
  if (!target) throw new HTTPException(400, { message: 'That isn’t a Solana address or a .skr name we can find.' })
  if (members.some((m) => m.wallet === target.wallet)) throw new HTTPException(409, { message: 'That wallet is already in this crew.' })
  // Tailgate athletes choose who sees them: only verified Seekers on the public Seeker League board
  // can be scouted, and then in percentages only. Anyone else's row is saved but stays dormant (see
  // liveRow), and the answer is the same as for any wallet, so it reveals nothing.
  const athlete = await c.env.DB.prepare('SELECT sgt_mint IS NOT NULL AND in_seeker_league = 1 AS public FROM athletes WHERE wallet = ?')
    .bind(target.wallet)
    .first<{ public: number }>()
  const label = nickname || target.name || `${target.wallet.slice(0, 4)}…${target.wallet.slice(-4)}`
  await c.env.DB.prepare('INSERT OR IGNORE INTO crew_members (crew_id, wallet, label, joined_at, scouted_by) VALUES (?, ?, ?, ?, ?)')
    .bind(crew.id, target.wallet, label, Date.now(), c.var.wallet)
    .run()
  // Their recent trades start arriving now, not at the next scheduled sync (for guests, while the
  // day's allowance lasts).
  const guestOverAllowance = async () => {
    const me = await c.env.DB.prepare('SELECT sgt_mint IS NOT NULL AS verified FROM athletes WHERE wallet = ?')
      .bind(c.var.wallet)
      .first<{ verified: number }>()
    if (me?.verified) return false
    const today = await c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM crew_members m JOIN athletes a ON a.wallet = m.scouted_by
       WHERE m.joined_at > ? AND a.sgt_mint IS NULL`,
    )
      .bind(Date.now() - 86_400_000)
      .first<{ n: number }>()
    return (today?.n ?? 0) > GUEST_SCOUT_SYNCS_PER_DAY
  }
  if ((!athlete || athlete.public) && !(await guestOverAllowance()))
    c.executionCtx.waitUntil(syncWallet(c.env, target.wallet).catch(() => undefined))
  return c.json({ wallet: target.wallet, name: label }, 201)
})

/** Stop scouting a wallet: the athlete who added it, or the crew's starter. */
crews.delete('/:id/scouts/:wallet', async (c) => {
  const { crew, members } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  const scout = members.find((m) => m.wallet === c.req.param('wallet') && m.scouted_by != null)
  if (!scout) throw new HTTPException(404, { message: 'That wallet isn’t a scout here.' })
  if (scout.scouted_by !== c.var.wallet && crew.created_by !== c.var.wallet)
    throw new HTTPException(403, { message: 'Only whoever added this scout, or the crew’s starter, can drop it.' })
  await c.env.DB.prepare('DELETE FROM crew_members WHERE crew_id = ? AND wallet = ?').bind(crew.id, scout.wallet).run()
  return c.json({ ok: true })
})

crews.get('/:id', async (c) => {
  const { crew, members, isMember } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  return c.json({
    id: crew.id,
    name: crew.name,
    isDemo: crew.is_demo === 1,
    isCreator: crew.is_demo !== 1 && crew.created_by === c.var.wallet,
    inviteCode: isMember && crew.is_demo !== 1 ? crew.invite_code : null,
    members: members.map((m) => memberView(m, c.var.wallet)),
  })
})

/** The crew feed: every member's trades as CoinGecko reports them, newest first. */
/** Trades per feed page; the app asks for the next page when one comes back full. */
const FEED_PAGE = 40

/** Which trades are on the demo crew's first page, per isolate, briefly (see the feed). */
const demoHeads = new TtlCache<string[]>(20)
const DEMO_HEADS_TTL_MS = 20_000

/**
 * The ids on a feed page, newest first: each wallet's newest from its own index, merged here.
 * One query over the whole crew would read and sort every trade they ever made to keep forty.
 */
async function feedPage(db: D1Database, wallets: string[], before: number, afterId: string) {
  const heads = await db.batch(
    wallets.map((w) =>
      db
        .prepare(
          `SELECT id, block_ts FROM trades WHERE wallet = ?
             AND (block_ts < ? OR (block_ts = ? AND ? != '' AND id < ?))
           ORDER BY block_ts DESC, id DESC LIMIT ${FEED_PAGE}`,
        )
        .bind(w, before, before, afterId, afterId),
    ),
  )
  return heads
    .flatMap((h) => (h.results ?? []) as { id: string; block_ts: number }[])
    .sort((a, b) => b.block_ts - a.block_ts || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(0, FEED_PAGE)
    .map((r) => r.id)
}

/**
 * How often opening a crew with no verified Seeker of its own refreshes it, and how many wallets
 * at a time: free keypairs can make crews full of scouts, and each refresh spends CoinGecko
 * credits. The cron keeps those crews moving too, after the verified ones.
 */
export const GUEST_FEED_PACE = { freshMs: 30 * 60_000, most: 1 }

crews.get('/:id/feed', async (c) => {
  const { crew, members } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  // Older pages are already in D1; only the first page waits on fresh trades.
  const first = !c.req.query('before')
  const trusted = crew.is_demo === 1 || members.some((m) => m.scouted_by == null && m.sgt_mint != null)
  const gotNew = first
    ? await syncMembers(
        c,
        members.filter((m) => m.live === 1).map((m) => m.wallet),
        trusted ? undefined : GUEST_FEED_PACE,
      )
    : false

  // Cursor "time:id" (older clients send just a time). Ties on time are broken by id.
  const [beforeTs, beforeId] = (c.req.query('before') ?? '').split(':')
  const before = Number(beforeTs) || Date.now() + 1
  const afterId = beforeId ?? ''
  // A quiet scout's trades never show (see liveRow).
  const wallets = members.filter((m) => m.live === 1).map((m) => m.wallet)
  if (!wallets.length) return c.json({ items: [] })
  // The demo crew's first page is the same for everyone who opens the app: which trades are on it
  // is kept for a few seconds, unless a sync just brought new ones. Who cheered or tailed is per viewer.
  const shared = first && crew.is_demo === 1
  const headsKey = `${crew.id}|${wallets.join(',')}`
  const kept = shared && !gotNew ? demoHeads.get(headsKey) : undefined
  const pageIds = kept ?? (await feedPage(c.env.DB, wallets, before, afterId))
  if (shared && !kept) demoHeads.set(headsKey, pageIds, DEMO_HEADS_TTL_MS)
  if (!pageIds.length) return c.json({ items: [] })
  const rows = (
    await c.env.DB.prepare(
      `SELECT t.*, k.symbol, k.name AS token_name, k.image_url,
         (SELECT COUNT(*) FROM kudos WHERE trade_id = t.id AND counted = 1) AS kudos,
         EXISTS (SELECT 1 FROM kudos WHERE trade_id = t.id AND from_wallet = ? AND counted = 1) AS you_gave,
         (SELECT COUNT(*) FROM tails WHERE trade_id = t.id) AS tails,
         EXISTS (SELECT 1 FROM tails WHERE trade_id = t.id AND wallet = ?) AS you_tailed,
         (SELECT note FROM trade_notes WHERE trade_id = t.id AND wallet = t.wallet) AS note
       FROM trades t LEFT JOIN tokens k ON k.address = t.token_address
       WHERE t.id IN (${pageIds.map(() => '?').join(',')})
       ORDER BY t.block_ts DESC, t.id DESC`,
    )
      .bind(c.var.wallet, c.var.wallet, ...pageIds)
      .all<
        TradeRow & {
          symbol: string | null
          token_name: string | null
          image_url: string | null
          kudos: number
          you_gave: number
          tails: number
          you_tailed: number
          note: string | null
        }
      >()
  ).results
  // A buy they've since sold: copying it now is buying what they've left.
  const exits = await exitsOf(
    c.env.DB,
    rows.filter((r) => r.side === 'buy'),
    chainHoldings(c.env.SOLANA_RPC_URL),
  )

  // Current prices only add the "since they bought" move; the feed still shows if CoinGecko is down.
  const prices: Record<string, number> = rows.length
    ? await new CoinGecko(c.env).tokenPrices(rows.map((r) => r.token_address)).catch(() => ({}))
    : {}
  const byWallet = new Map(members.map((m) => [m.wallet, m]))
  return c.json({
    items: rows.map((r) => {
      const m = byWallet.get(r.wallet)!
      const hideAmounts = amountsHidden(m, c.var.wallet)
      const exit = exits.get(r.id)
      return {
        id: r.id,
        athlete: memberView(m),
        side: r.side,
        token: { address: r.token_address, symbol: r.symbol, name: r.token_name, imageUrl: r.image_url },
        tokenAmount: hideAmounts ? null : r.token_amount,
        volumeUsd: hideAmounts ? null : r.volume_usd,
        priceUsd: r.price_usd,
        nowPriceUsd: prices[r.token_address] ?? null,
        changePct: changeSinceTrade(rowToTrade(r), prices[r.token_address]),
        dex: r.pool_dex,
        // The transaction would show the amount on any explorer.
        txHash: hideAmounts ? null : r.tx_hash,
        at: r.block_ts,
        isAnomalous: r.is_anomalous === 1,
        kudos: r.kudos,
        youGaveKudos: r.you_gave === 1,
        tails: r.tails,
        youTailed: r.you_tailed === 1,
        /** For a buy: when they got out of it (half sold), if they have. */
        soldAt: exit?.at ?? null,
        /** The average price they sold at on the way out, so a grouped run can score its own round trip. */
        soldPriceUsd: exit && exit.avgPriceUsd > 0 ? exit.avgPriceUsd : null,
        /** Their round trip on a buy they've got out of: their sell price against their buy. */
        soldPct: exit && r.price_usd > 0 && exit.avgPriceUsd > 0 ? (exit.avgPriceUsd / r.price_usd - 1) * 100 : null,
        // Why notes are for the crews you trade with: never shown to strangers scouting an athlete.
        note: m.scouted_by != null && m.is_athlete === 1 ? null : r.note,
      }
    }),
  })
})

/**
 * Each crew's scores, for at most a minute per isolate. Keyed by the roster too, so a join or
 * leave shows straight away. Who sees amounts is applied per viewer, after the cache.
 */
const crewScores = new TtlCache<Promise<unknown>>(200)
const CREW_TABLE_TTL_MS = 60_000

/** For tests: forget computed crew tables. */
export function clearCrewTables() {
  crewScores.clear()
  demoHeads.clear()
}

type Ctx = Parameters<typeof syncMembers>[0]

/** A crew's week, best first: CoinGecko trades scored at current prices, cached for a minute. */
async function weekScores(c: Ctx, crewId: string, members: MemberRow[]) {
  const range = weekRange(Date.now())
  // Everyone on the roster gets a row; only live rows' trades are read, so a quiet scout sits
  // unranked like any scout that hasn't traded this week.
  const everyone = members.map((m) => m.wallet)
  const wallets = members.filter((m) => m.live === 1).map((m) => m.wallet)
  if (!everyone.length) return { range, scores: [] as WeeklyScore[] }
  const key = `${crewId}:${range.start}:${[...everyone].sort().join(',')}:${[...wallets].sort().join(',')}`
  const scores = (await crewScores.wrap(key, CREW_TABLE_TTL_MS, async () => {
    await syncMembers(c, wallets)
    const trades = wallets.length
      ? (
          await c.env.DB.prepare(
            `SELECT * FROM trades WHERE wallet IN (${wallets.map(() => '?').join(',')}) AND block_ts >= ? AND block_ts < ?`,
          )
            .bind(...wallets, range.start, range.end)
            .all<TradeRow>()
        ).results.map(rowToTrade)
      : []
    const { marks, capped } = trades.length
      ? await new CoinGecko(c.env).tokenMarks(trades.map((t) => t.tokenAddress))
      : { capped: new Set<string>(), marks: {} }
    const own = tradesByWallet(trades)
    return rankScores(everyone.map((w) => scoreWeek(w, own.get(w) ?? [], marks, range, capped)))
  })) as WeeklyScore[]
  return { range, scores }
}

/** This week's crew table, scored from CoinGecko trades and current prices. */
crews.get('/:id/league', async (c) => {
  const { members } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  const { range, scores } = await weekScores(c, c.req.param('id'), members)
  if (!members.length) return c.json({ weekStart: range.start, weekEnd: range.end, rules: RANK_RULES, rows: [] })
  const byWallet = new Map(members.map((m) => [m.wallet, m]))
  return c.json({
    weekStart: range.start,
    weekEnd: range.end,
    rules: RANK_RULES,
    rows: scores.map((s, i) => {
      const m = byWallet.get(s.wallet)!
      const hideAmounts = amountsHidden(m, c.var.wallet)
      return { rank: s.ranked ? i + 1 : null, athlete: memberView(m), ...publicScore(s, hideAmounts) }
    }),
  })
})

/**
 * "Share my week": snapshots your own standing in this crew (percentages only, never dollars) and
 * returns the invite link that shows it. Only you can make yours; the demo crew has no invite.
 */
crews.post('/:id/brag', async (c) => {
  const { crew, members, isMember } = await loadCrew(c, c.req.param('id'), c.var.wallet)
  if (crew.is_demo === 1 || !isMember) throw new HTTPException(403, { message: 'Share your week from one of your own crews.' })
  // Your place is among the crew's athletes; scouts are on the table, not in the count.
  const { range, scores } = await weekScores(
    c,
    crew.id,
    members.filter((m) => m.scouted_by == null),
  )
  const i = scores.findIndex((s) => s.wallet === c.var.wallet)
  const mine = scores[i]
  if (!mine || mine.boughtUsd <= 0) throw new HTTPException(409, { message: 'Make a trade this week first, then share how it went.' })
  const me = members.find((m) => m.wallet === c.var.wallet)!
  const best = mine.best
    ? await c.env.DB.prepare('SELECT symbol FROM tokens WHERE address = ?').bind(mine.best.tokenAddress).first<{ symbol: string | null }>()
    : null
  const name = me.skr_name ?? me.label ?? `${me.wallet.slice(0, 4)}…${me.wallet.slice(-4)}`
  // One brag per athlete, crew and week (a unique index): sharing again refreshes it, so links
  // already sent stay current, and a double tap can't make two.
  const saved = await c.env.DB.prepare(
    `INSERT INTO brags (id, crew_id, wallet, name, roi_pct, rank, of_n, best_symbol, best_pct, week_start, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(crew_id, wallet, week_start) DO UPDATE SET name = excluded.name, roi_pct = excluded.roi_pct, rank = excluded.rank,
       of_n = excluded.of_n, best_symbol = excluded.best_symbol, best_pct = excluded.best_pct, created_at = excluded.created_at
     RETURNING id`,
  )
    .bind(
      crypto.randomUUID().replace(/-/g, '').slice(0, 12),
      crew.id,
      c.var.wallet,
      name,
      mine.roiPct,
      mine.ranked ? i + 1 : null,
      scores.filter((s) => s.ranked).length,
      best?.symbol ?? null,
      mine.best?.returnPct ?? null,
      range.start,
      Date.now(),
    )
    .first<{ id: string }>()
  const id = saved!.id
  return c.json({ id, inviteCode: crew.invite_code, name, roiPct: mine.roiPct, rank: mine.ranked ? i + 1 : null }, 201)
})
