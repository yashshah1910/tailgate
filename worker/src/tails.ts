import type { ParsedTx } from './kudos'

/**
 * Checks that a confirmed transaction is `wallet` swapping `mint`: it succeeded, `wallet` signed
 * it, and a token account of `wallet`'s holds `mint` afterwards or held it before. That is enough
 * to show a tail; the app never asks the server to move anything.
 */
export function checkTailTx(
  tx: (ParsedTx & { meta: { preTokenBalances?: { mint: string; owner?: string }[] } | null }) | null,
  wallet: string,
  mint: string,
) {
  if (!tx) return { ok: false as const, reason: 'Transaction not found yet.' }
  if (tx.meta?.err) return { ok: false as const, reason: 'Transaction failed.' }
  const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => String(k.pubkey))
  if (!signers.includes(wallet)) return { ok: false as const, reason: 'Not signed by you.' }
  const balances = [...(tx.meta?.preTokenBalances ?? []), ...(tx.meta?.postTokenBalances ?? [])]
  if (!balances.some((b) => b.mint === mint && b.owner === wallet))
    return { ok: false as const, reason: "This transaction didn't trade that token." }
  return { ok: true as const }
}
