import type { ParsedTx } from './kudos'

/** How long after a trade a matching swap still counts as tailing it. */
export const TAIL_WINDOW_MS = 24 * 60 * 60 * 1000

/** Past this move from the trader's price, copying is chasing: the app's rule too. */
export const CHASE_PCT = 30

interface TokenBalance {
  accountIndex: number
  mint: string
  owner?: string
  uiTokenAmount?: { amount?: string; decimals?: number }
}

/** jsonParsed instructions carry the program they ran as `programId`. */
interface RanInstruction {
  programId?: string
}

export type TailTx =
  | (Omit<ParsedTx, 'meta'> & {
      blockTime?: number | bigint | null
      meta: {
        err: unknown
        preTokenBalances?: TokenBalance[]
        postTokenBalances?: TokenBalance[]
        innerInstructions?: { instructions: RanInstruction[] }[] | null
      } | null
    })
  | null

/** Whether Jupiter actually ran in the transaction (top level or called by another program), not just listed. */
function ranJupiter(tx: NonNullable<TailTx>) {
  const top = tx.transaction.message.instructions as RanInstruction[]
  const inner = (tx.meta?.innerInstructions ?? []).flatMap((i) => i.instructions)
  return [...top, ...inner].some((i) => String(i.programId) === JUPITER_PROGRAM)
}

/** `owner`'s balance of `mint` before a transaction, and how much it changed, in the token's smallest unit. */
function balanceChange(meta: NonNullable<NonNullable<TailTx>['meta']>, owner: string, mint: string) {
  const total = (rows: TokenBalance[] | undefined) =>
    (rows ?? []).filter((b) => b.mint === mint && b.owner === owner).reduce((n, b) => n + BigInt(b.uiTokenAmount?.amount ?? '0'), 0n)
  const before = total(meta.preTokenBalances)
  const decimals = [...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])].find((b) => b.mint === mint)?.uiTokenAmount
    ?.decimals
  return { before, change: total(meta.postTokenBalances) - before, decimals }
}

/** The smallest buy that counts as a tail: the app's own smallest is $5, so this only stops dust padding a record. */
export const MIN_TAIL_USD = 1

/**
 * Jupiter's swap program, which every tail the app builds goes through. Program ids are always in
 * a transaction's own account keys (never a lookup table), so its presence is a fair test.
 */
export const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'

/**
 * Checks that a confirmed transaction is `wallet` tailing a trade: it succeeded, `wallet` signed
 * it, it's a Jupiter swap (not a transfer in from a second wallet, which would score a copy at the
 * trader's price without buying anything), it landed after the trade, and it moved `wallet`'s
 * balance of the token the same way the trade did (up for a buy, down for a sell). The app never
 * asks the server to move anything.
 */
export function checkTailTx(
  tx: TailTx,
  wallet: string,
  trade: { token_address: string; side: string; block_ts: number; price_usd?: number | null },
) {
  if (!tx) return { ok: false as const, reason: 'Transaction not found yet.' }
  if (tx.meta?.err) return { ok: false as const, reason: 'Transaction failed.' }
  const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => String(k.pubkey))
  if (!signers.includes(wallet)) return { ok: false as const, reason: 'Not signed by you.' }
  // Listing the program as a spare account isn't enough: a transfer from a second wallet would pass.
  if (!ranJupiter(tx)) return { ok: false as const, reason: 'Only a swap through Jupiter counts as a tail.' }
  // CoinGecko's trade time is to the second; a tail can't come before the move it follows, and a
  // swap long after it is just a trade of your own.
  if (tx.blockTime == null || Number(tx.blockTime) * 1000 < trade.block_ts - 1000)
    return { ok: false as const, reason: 'This transaction is older than the trade.' }
  if (Number(tx.blockTime) * 1000 > trade.block_ts + TAIL_WINDOW_MS)
    return { ok: false as const, reason: 'Tails count for a day after the trade.' }
  const { before, change, decimals } = tx.meta
    ? balanceChange(tx.meta, wallet, trade.token_address)
    : { before: 0n, change: 0n, decimals: undefined }
  if (change === 0n) return { ok: false as const, reason: "This transaction didn't trade that token." }
  if ((trade.side === 'buy') !== change > 0n)
    return {
      ok: false as const,
      reason: trade.side === 'buy' ? 'This transaction sold it, not bought it.' : 'This transaction bought it, not sold it.',
    }
  // Priced at the trader's fill: a dust buy would add a tail to your record without risking anything.
  const usd = decimals != null && trade.price_usd ? (Number(change) / 10 ** decimals) * trade.price_usd : null
  if (trade.side === 'buy' && usd != null && usd < MIN_TAIL_USD)
    return { ok: false as const, reason: `Too small to count: a tail is $${MIN_TAIL_USD} or more.` }
  // A sale's share of what you held, from the chain, so a trim can't be reported as getting out.
  const share = change < 0n && before > 0n ? Math.max(1, Math.min(100, Math.round(Number((-change * 1000n) / before) / 10))) : null
  return { ok: true as const, share }
}
