import { address } from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { USDC_MINT } from '@/features/tail/jupiter'
import { groupDigits } from '@/features/ui/format'

/** Left for network and priority fees, plus rent for a new token account. */
export const SOL_FEE_RESERVE_LAMPORTS = 10_000_000n

/**
 * Checks the wallet can cover a tail before the wallet opens, so a short balance is a clear
 * message here rather than a failed simulation there.
 */
export async function assertCanPay(client: SolanaClient, owner: string, payWith: 'USDC' | 'SOL', inAmount: bigint) {
  const { value: lamports } = await client.rpc.getBalance(address(owner)).send()
  if (payWith === 'SOL') {
    if (lamports < inAmount + SOL_FEE_RESERVE_LAMPORTS)
      throw new Error(
        `Not enough SOL: you have ${fmt(lamports, 9)} and this tail needs about ${fmt(inAmount + SOL_FEE_RESERVE_LAMPORTS, 9)} with fees.`,
      )
    return
  }
  if (lamports < SOL_FEE_RESERVE_LAMPORTS)
    throw new Error(`You need about ${fmt(SOL_FEE_RESERVE_LAMPORTS, 9)} SOL for network fees.`)
  const { amount: usdc } = await tokenBalance(client, owner, USDC_MINT)
  if (usdc < inAmount)
    throw new Error(`Not enough USDC: you have $${fmt(usdc, 6)}. Try a smaller amount or pay with SOL.`)
}

function fmt(units: bigint, decimals: number) {
  return groupDigits(Number(units) / 10 ** decimals, decimals === 6 ? 2 : 4)
}

/**
 * All of `owner`'s balance of `mint`, in the token's smallest unit, across its token accounts,
 * with the mint's decimals as the chain reports them (null when there is no account).
 */
export async function tokenBalance(client: SolanaClient, owner: string, mint: string) {
  const { value: accounts } = await client.rpc
    .getTokenAccountsByOwner(address(owner), { mint: address(mint) }, { encoding: 'jsonParsed' })
    .send()
  let amount = 0n
  let decimals: number | null = null
  for (const a of accounts) {
    const info = (a.account.data as { parsed?: { info?: { tokenAmount?: { amount?: string; decimals?: number } } } })
      .parsed?.info
    amount += BigInt(info?.tokenAmount?.amount ?? '0')
    decimals ??= info?.tokenAmount?.decimals ?? null
  }
  return { amount, decimals }
}

/** Checks a sell can go ahead: enough of the token, and SOL left for fees. */
export async function assertCanSell(client: SolanaClient, owner: string, mint: string, inAmount: bigint) {
  const { value: lamports } = await client.rpc.getBalance(address(owner)).send()
  if (lamports < SOL_FEE_RESERVE_LAMPORTS)
    throw new Error(`You need about ${fmt(SOL_FEE_RESERVE_LAMPORTS, 9)} SOL for network fees.`)
  if ((await tokenBalance(client, owner, mint)).amount < inAmount)
    throw new Error('You hold less of this token than when the quote was made. Pull to refresh and try again.')
}
