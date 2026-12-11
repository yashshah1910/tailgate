import { liveRow } from '../live-rows'
import { rememberTrending, trendedRecently } from '../trending'
import { address, createSolanaRpc } from '@solana/kit'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { CoinGecko } from '../coingecko'
import { requireSession, type AppEnv } from '../session'
import { SOL } from '../trades'
import { chainHoldings, crewTradeSoldAt } from '../exits'

export const token = new Hono<AppEnv>()
token.use('*', requireSession)

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

/**
 * Regulated tokenized-asset issuers, as the chain shows them. Their tokens keep mint and freeze
 * control on purpose (issuing, redeeming, compliance), so those aren't rug signs. Anyone can *name*
 * another wallet as their mint authority, so a token counts only when it is a Token-2022 mint whose
 * mint AND freeze authorities are both the issuer's: freeze can't be pointed elsewhere to fake it.
 */
export const KNOWN_ISSUERS: { name: string; mintAuthority: string; freezeAuthority: string; extensions: string[] }[] = [
  // xStocks (Backed): shared by NVDAx, SPCXx, GLDx and the rest.
  {
    freezeAuthority: 'JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs',
    mintAuthority: '7pt9tkctJPK7PPNQJ77GKg8ZffSF6QxoMiCFYHxrtaCj',
    name: 'xStocks',
    // The compliance controls every xStocks mint carries. Any other risky extension is still flagged.
    extensions: ['permanentDelegate', 'defaultAccountState', 'pausableConfig', 'transferHook'],
  },
]

/**
 * Token-2022 extensions that let someone other than the holder move, block, tax or freeze tokens.
 * Each is a reason to look twice before buying.
 */
export const RISKY_EXTENSIONS = [
  'permanentDelegate',
  'transferHook',
  'transferFeeConfig',
  'pausableConfig',
  'defaultAccountState',
  'nonTransferable',
] as const

export interface MintInfo {
  decimals: number
  mintAuthority: string | null
  freezeAuthority: string | null
  program: string
  extensions: string[]
}

/** Listed by Pulse in the last day, or trending right now (and noted, for the next request). */
async function trendingNowOrLately(env: AppEnv['Bindings'], cg: CoinGecko, mint: string) {
  if (await trendedRecently(env, mint)) return true
  const now = await cg.trendingTokens(20).catch(() => [])
  await rememberTrending(env, now).catch(() => undefined)
  return now.some((t) => t.address === mint)
}

/** The issuer behind a mint, only when the program and both authorities all match it. */
function knownIssuer(m: MintInfo | null) {
  if (!m || m.program !== TOKEN_2022) return null
  return KNOWN_ISSUERS.find((i) => i.mintAuthority === m.mintAuthority && i.freezeAuthority === m.freezeAuthority) ?? null
}

export function issuerOf(m: MintInfo | null) {
  return knownIssuer(m)?.name ?? null
}

const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'

/**
 * Bridges whose program is the only thing that can mint their wrapped tokens, and only against the
 * same amount locked on the home chain. The authority is the bridge program's own address, so a
 * token naming it gives minting away to the bridge: it can't be pointed there to keep control.
 */
export const KNOWN_BRIDGES: { name: string; mintAuthority: string }[] = [
  // Wormhole token bridge, the mint signer behind WBTC, WETH and the other Portal tokens.
  { mintAuthority: 'BCD75RNBHrJJpW4dXVagL5mPjzRLnVZq4YirJdjEYMV7', name: 'Wormhole' },
]

/** The bridge minting this token, only for a plain SPL mint with no freeze authority. */
export function bridgeOf(m: MintInfo | null) {
  if (!m || m.program !== SPL_TOKEN || m.freezeAuthority) return null
  return KNOWN_BRIDGES.find((b) => b.mintAuthority === m.mintAuthority)?.name ?? null
}

/**
 * The risky extensions a mint has, in a stable order, split into the ones its recognised issuer
 * is known to use (`expected`) and the rest, which are always flagged.
 */
export function riskyExtensions(m: MintInfo) {
  const allowed = knownIssuer(m)?.extensions ?? []
  const all = RISKY_EXTENSIONS.filter((e) => m.extensions.includes(e))
  return { expected: all.filter((e) => allowed.includes(e)), unexpected: all.filter((e) => !allowed.includes(e)) }
}

/** The mint account itself: exact decimals and whether the mint and freeze authorities are gone. */
async function readMint(rpcUrl: string, mint: string): Promise<MintInfo | null> {
  try {
    const res = await createSolanaRpc(rpcUrl).getAccountInfo(address(mint), { encoding: 'jsonParsed' }).send()
    const data = res.value?.data as
      | {
          parsed?: {
            type?: string
            info?: {
              decimals?: number
              mintAuthority?: string | null
              freezeAuthority?: string | null
              extensions?: { extension: string }[]
            }
          }
        }
      | undefined
    const info = data?.parsed?.type === 'mint' ? data.parsed.info : undefined
    if (!info || typeof info.decimals !== 'number') return null
    return {
      decimals: info.decimals,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      program: String(res.value?.owner ?? ''),
      extensions: (info.extensions ?? []).map((e) => e.extension),
    }
  } catch {
    return null
  }
}

/** Revoked, active, or unknown (null) when neither the chain nor CoinGecko says. */
function revoked(onChain: MintInfo | null, key: 'mintAuthority' | 'freezeAuthority', cg: string | null | undefined) {
  if (onChain) return onChain[key] == null
  if (cg === 'no') return true
  if (cg === 'yes') return false
  return null
}

/**
 * Everything the token sheet needs before someone tails a trade:
 * a 7-day chart, the crew's entries on it, a safety strip and the deepest pool.
 */
token.get('/:mint', async (c) => {
  const mint = c.req.param('mint')
  if (!BASE58.test(mint)) throw new HTTPException(400, { message: 'Not a Solana token address.' })
  // Only tokens someone on Tailgate traded, or that Pulse lists as trending: the sheet is not a free
  // proxy for any address.
  const crewId = c.req.query('crew')
  const cg = new CoinGecko(c.env)
  const known = await c.env.DB.prepare('SELECT 1 FROM trades WHERE token_address = ? LIMIT 1').bind(mint).first()
  if (!known && !(await trendingNowOrLately(c.env, cg, mint)))
    throw new HTTPException(404, { message: 'Tailgate only shows tokens traded by athletes it follows.' })

  const [info, pools, weekly, prices, onChain] = await Promise.all([
    cg.tokenInfo(mint),
    cg.tokenPools(mint),
    cg.tokenOhlcv(mint, 'hour', 4, 42),
    cg.tokenPrices([mint, SOL]),
    readMint(c.env.SOLANA_RPC_URL, mint),
  ])
  // Tokens younger than a couple of days have too few 4-hour candles to draw: use 15-minute ones.
  const young = weekly.length < 12
  const ohlcv = young ? await cg.tokenOhlcv(mint, 'minute', 15, 96).catch(() => weekly) : weekly
  const a = info.data.attributes as {
    name?: string
    symbol?: string
    image_url?: string | null
    gt_score?: number | null
    mint_authority?: string | null
    freeze_authority?: string | null
    is_honeypot?: string | null
    holders?: { count?: number; distribution_percentage?: { top_10?: string } } | null
  }

  let entries: { id: string; wallet: string; side: string; priceUsd: number; at: number; name: string | null }[] = []
  let tradeSoldAt: number | null = null
  if (crewId) {
    const member = await c.env.DB.prepare(
      'SELECT 1 FROM crews c WHERE c.id = ? AND (c.is_demo = 1 OR EXISTS (SELECT 1 FROM crew_members WHERE crew_id = c.id AND wallet = ? AND scouted_by IS NULL))',
    )
      .bind(crewId, c.var.wallet)
      .first()
    if (member) {
      const rows = await c.env.DB.prepare(
        `SELECT t.id, t.wallet, t.side, t.price_usd, t.block_ts, COALESCE(a.skr_name, m.label) AS name
         FROM trades t JOIN crew_members m ON m.wallet = t.wallet AND m.crew_id = ? AND ${liveRow('m')}
         LEFT JOIN athletes a ON a.wallet = t.wallet
         WHERE t.token_address = ? AND t.is_anomalous = 0 ORDER BY t.block_ts DESC LIMIT 50`,
      )
        .bind(crewId, mint)
        .all<{ id: string; wallet: string; side: string; price_usd: number; block_ts: number; name: string | null }>()
      entries = rows.results.map((r) => ({ id: r.id, wallet: r.wallet, side: r.side, priceUsd: r.price_usd, at: r.block_ts, name: r.name }))
      // Opened on a crew trade (a push, a card): whether the trader is out of that buy since, by the
      // same rule as the feed, so a buy they've left is never offered as a tail.
      const tradeId = c.req.query('trade')
      if (tradeId) tradeSoldAt = await crewTradeSoldAt(c.env.DB, crewId, tradeId, mint, chainHoldings(c.env.SOLANA_RPC_URL))
    }
  }

  const top = pools.data[0]?.attributes
  return c.json({
    address: mint,
    name: a.name ?? null,
    symbol: a.symbol ?? null,
    // Only tokens someone Tailgate follows traded show their logo: a trending stranger's isn't vetted.
    imageUrl: known && a.image_url && a.image_url !== 'missing.png' ? a.image_url : null,
    decimals: onChain?.decimals ?? null,
    priceUsd: prices[mint] ?? null,
    solPriceUsd: prices[SOL] ?? null,
    chart: ohlcv.map(([t, , , , close]) => ({ t: t * 1000, close })),
    chartRange: young ? '24h' : '7d',
    entries,
    tradeSoldAt,
    safety: {
      gtScore: a.gt_score ?? null,
      mintAuthorityRevoked: revoked(onChain, 'mintAuthority', a.mint_authority),
      freezeAuthorityRevoked: revoked(onChain, 'freezeAuthority', a.freeze_authority),
      honeypot: a.is_honeypot ?? 'unknown',
      issuer: issuerOf(onChain),
      bridge: bridgeOf(onChain),
      // Null when the mint couldn't be read; an empty list means none of the risky ones.
      extensions: onChain ? riskyExtensions(onChain).unexpected : null,
      issuerExtensions: onChain ? riskyExtensions(onChain).expected : [],
      holders: a.holders?.count ?? null,
      top10HolderPct: a.holders?.distribution_percentage?.top_10 != null ? Number(a.holders.distribution_percentage.top_10) : null,
    },
    pool: top
      ? { address: top.address, name: top.name, reserveUsd: Number(top.reserve_in_usd), volume24hUsd: Number(top.volume_usd.h24) }
      : null,
  })
})
