import { findAssociatedTokenPda } from '@solana-program/token'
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
 * `owner`'s balance of `mint` that a swap can spend, in the token's smallest unit: its associated
 * token account, the one Jupiter swaps from (a balance in any other account of the mint would
 * fail the swap). The mint's decimals come from the chain (null when there is no account).
 */
export async function tokenBalance(client: SolanaClient, owner: string, mint: string) {
  const { value: accounts } = await client.rpc
    .getTokenAccountsByOwner(address(owner), { mint: address(mint) }, { encoding: 'jsonParsed' })
    .send()
  // The associated account for each token program holding one (Token or Token-2022).
  const programs = [...new Set(accounts.map((a) => a.account.owner))]
  const associated = new Set<string>(
    await Promise.all(
      programs.map(
        async (tokenProgram) =>
          (await findAssociatedTokenPda({ mint: address(mint), owner: address(owner), tokenProgram }))[0],
      ),
    ),
  )
  let amount = 0n
  let decimals: number | null = null
  for (const a of accounts) {
    const info = (a.account.data as { parsed?: { info?: { tokenAmount?: { amount?: string; decimals?: number } } } })
      .parsed?.info
    decimals ??= info?.tokenAmount?.decimals ?? null
    if (associated.has(a.pubkey)) amount += BigInt(info?.tokenAmount?.amount ?? '0')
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
