import { describe, expect, it } from 'vitest'
import { checkKudosTx, kudosMemo, SKR_MINT, type ParsedTx } from '../src/kudos'

/** alice tips; bobAta is the SKR account receiving it, owned by `owner` (bob unless overridden). */
function tx(over: { err?: unknown; signer?: string; memo?: string; skr?: boolean; owner?: string; amount?: string } = {}): ParsedTx {
  const instructions: ParsedTx['transaction']['message']['instructions'] = [
    { program: 'spl-memo', parsed: over.memo ?? kudosMemo('trade1') },
  ]
  if (over.skr)
    instructions.push({
      program: 'spl-token',
      parsed: {
        type: 'transferChecked',
        info: { mint: SKR_MINT, authority: 'alice', destination: 'bobAta', tokenAmount: { amount: over.amount ?? '1000000' } },
      },
    })
  return {
    meta: { err: over.err ?? null, postTokenBalances: [{ accountIndex: 2, mint: SKR_MINT, owner: over.owner ?? 'bob' }] },
    transaction: {
      message: {
        accountKeys: [
          { pubkey: over.signer ?? 'alice', signer: true },
          { pubkey: 'bob', signer: false },
          { pubkey: 'bobAta', signer: false },
        ],
        instructions,
      },
    },
  }
}

describe('checkKudosTx', () => {
  it('accepts a memo kudos signed by the sender, without SKR', () => {
    expect(checkKudosTx(tx(), 'alice', 'bob', 'trade1')).toEqual({ ok: true, skr: false })
  })
  it('counts SKR that reached the trader', () => {
    expect(checkKudosTx(tx({ skr: true }), 'alice', 'bob', 'trade1')).toEqual({ ok: true, skr: true })
  })
  it('does not count SKR sent to someone else', () => {
    expect(checkKudosTx(tx({ skr: true, owner: 'mallory' }), 'alice', 'bob', 'trade1')).toEqual({ ok: true, skr: false })
  })
  it('does not count dust as a kudos', () => {
    expect(checkKudosTx(tx({ skr: true, amount: '1' }), 'alice', 'bob', 'trade1')).toEqual({ ok: true, skr: false })
  })
  it('rejects failed, foreign or unrelated transactions', () => {
    expect(checkKudosTx(null, 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ err: { InstructionError: [] } }), 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ signer: 'mallory' }), 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ memo: kudosMemo('other') }), 'alice', 'bob', 'trade1').ok).toBe(false)
  })
})

describe('devnet kudos RPC', () => {
  it("uses a provider's devnet, never one the Worker may be refused by, when it can", async () => {
    const { devnetRpcUrl } = await import('../src/routes/kudos')
    expect(devnetRpcUrl({ SOLANA_RPC_URL: 'https://mainnet.helius-rpc.com/?api-key=k' })).toBe('https://devnet.helius-rpc.com/?api-key=k')
    expect(devnetRpcUrl({ SOLANA_DEVNET_RPC_URL: 'https://dev.example/', SOLANA_RPC_URL: 'x' })).toBe('https://dev.example/')
    expect(devnetRpcUrl({ SOLANA_RPC_URL: 'https://rpc.other.example/' })).toBe('https://api.devnet.solana.com')
  })
})
