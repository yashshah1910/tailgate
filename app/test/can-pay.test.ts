import { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token'
import { address } from '@solana/kit'
import { describe, expect, it } from 'vitest'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { assertCanPay, SOL_FEE_RESERVE_LAMPORTS, tokenBalance } from '@/features/tail/can-pay'

const OWNER = 'So11111111111111111111111111111111111111112'

const OTHER_ACCOUNT = 'Other1111111111111111111111111111111111111'

/** The first balance sits in the associated account for whatever mint is asked; the rest elsewhere. */
function client(lamports: bigint, balances: string[] = []) {
  const send = <T>(value: T) => ({ send: async () => ({ value }) })
  return {
    rpc: {
      getBalance: () => send(lamports),
      getTokenAccountsByOwner: (owner: string, { mint }: { mint: string }) => ({
        send: async () => {
          const [ata] = await findAssociatedTokenPda({
            mint: address(mint),
            owner: address(owner),
            tokenProgram: TOKEN_PROGRAM_ADDRESS,
          })
          return {
            value: balances.map((amount, i) => ({
              account: {
                data: { parsed: { info: { tokenAmount: { amount, decimals: 6 } } } },
                owner: TOKEN_PROGRAM_ADDRESS,
              },
              pubkey: i === 0 ? ata : OTHER_ACCOUNT,
            })),
          }
        },
      }),
    },
  } as unknown as SolanaClient
}

describe('assertCanPay', () => {
  it('needs the SOL amount plus the fee reserve', async () => {
    await expect(assertCanPay(client(1_000_000_000n), OWNER, 'SOL', 990_000_000n)).resolves.toBeUndefined()
    await expect(assertCanPay(client(1_000_000_000n), OWNER, 'SOL', 990_000_001n)).rejects.toThrow(/Not enough SOL/)
  })

  it('needs SOL for fees when paying with USDC', async () => {
    await expect(assertCanPay(client(SOL_FEE_RESERVE_LAMPORTS - 1n, ['5000000']), OWNER, 'USDC', 1n)).rejects.toThrow(
      /network fees/,
    )
  })

  it('counts the USDC in the account a swap pays from', async () => {
    const c = client(SOL_FEE_RESERVE_LAMPORTS, ['3000000', '2000000'])
    await expect(assertCanPay(c, OWNER, 'USDC', 3_000_000n)).resolves.toBeUndefined()
    await expect(assertCanPay(c, OWNER, 'USDC', 3_000_001n)).rejects.toThrow(/Not enough USDC/)
  })
})

describe('tokenBalance', () => {
  it('counts only the associated account, which Jupiter swaps from, and reads decimals from the chain', async () => {
    // A sell of 7 would fail the swap: 4 of it sits in another account.
    expect(await tokenBalance(client(0n, ['3', '4']), OWNER, OWNER)).toEqual({ amount: 3n, decimals: 6 })
  })

  it('has no decimals when you hold no account', async () => {
    expect(await tokenBalance(client(0n, []), OWNER, OWNER)).toEqual({ amount: 0n, decimals: null })
  })
})
