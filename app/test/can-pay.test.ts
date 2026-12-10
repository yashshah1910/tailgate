import { describe, expect, it } from 'vitest'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'
import { assertCanPay, SOL_FEE_RESERVE_LAMPORTS, tokenBalance } from '@/features/tail/can-pay'

const OWNER = 'So11111111111111111111111111111111111111112'

function client(lamports: bigint, usdc: string[] = []) {
  const send = <T>(value: T) => ({ send: async () => ({ value }) })
  return {
    rpc: {
      getBalance: () => send(lamports),
      getTokenAccountsByOwner: () =>
        send(
          usdc.map((amount) => ({ account: { data: { parsed: { info: { tokenAmount: { amount, decimals: 6 } } } } } })),
        ),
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

  it('adds up USDC across token accounts', async () => {
    const c = client(SOL_FEE_RESERVE_LAMPORTS, ['3000000', '2000000'])
    await expect(assertCanPay(c, OWNER, 'USDC', 5_000_000n)).resolves.toBeUndefined()
    await expect(assertCanPay(c, OWNER, 'USDC', 5_000_001n)).rejects.toThrow(/Not enough USDC/)
  })
})

describe('tokenBalance', () => {
  it('sums every account and reads the decimals from the chain', async () => {
    expect(await tokenBalance(client(0n, ['3', '4']), OWNER, OWNER)).toEqual({ amount: 7n, decimals: 6 })
  })

  it('has no decimals when you hold no account', async () => {
    expect(await tokenBalance(client(0n, []), OWNER, OWNER)).toEqual({ amount: 0n, decimals: null })
  })
})
