import { address } from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { USDC_MINT } from '@/features/tail/jupiter'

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
  const { value: accounts } = await client.rpc
    .getTokenAccountsByOwner(address(owner), { mint: address(USDC_MINT) }, { encoding: 'jsonParsed' })
    .send()
  const usdc = accounts.reduce((sum, a) => {
    const info = (a.account.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } }).parsed?.info
    return sum + BigInt(info?.tokenAmount?.amount ?? '0')
  }, 0n)
  if (usdc < inAmount)
    throw new Error(`Not enough USDC: you have $${fmt(usdc, 6)}. Try a smaller amount or pay with SOL.`)
}

function fmt(units: bigint, decimals: number) {
  return (Number(units) / 10 ** decimals).toLocaleString('en-US', { maximumFractionDigits: decimals === 6 ? 2 : 4 })
}
