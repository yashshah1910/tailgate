import { describe, expect, it } from 'vitest'
import { checkKudosTx, kudosMemo, SKR_MINT, type ParsedTx } from '../src/kudos'

function tx(over: { err?: unknown; signer?: string; memo?: string; skr?: boolean } = {}): ParsedTx {
  const instructions: ParsedTx['transaction']['message']['instructions'] = [
    { program: 'spl-memo', parsed: over.memo ?? kudosMemo('trade1') },
  ]
  if (over.skr) instructions.push({ program: 'spl-token', parsed: { type: 'transferChecked', info: { mint: SKR_MINT, authority: 'alice' } } })
  return {
    meta: { err: over.err ?? null },
    transaction: { message: { accountKeys: [{ pubkey: over.signer ?? 'alice', signer: true }, { pubkey: 'bob', signer: false }], instructions } },
  }
}

describe('checkKudosTx', () => {
  it('accepts a memo kudos signed by the sender', () => {
    expect(checkKudosTx(tx(), 'alice', 'bob', 'trade1')).toEqual({ ok: true, skr: false, to: 'bob' })
  })
  it('notices an SKR tip', () => {
    expect(checkKudosTx(tx({ skr: true }), 'alice', 'bob', 'trade1')).toMatchObject({ ok: true, skr: true })
  })
  it('rejects failed, foreign or unrelated transactions', () => {
    expect(checkKudosTx(null, 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ err: { InstructionError: [] } }), 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ signer: 'mallory' }), 'alice', 'bob', 'trade1').ok).toBe(false)
    expect(checkKudosTx(tx({ memo: kudosMemo('other') }), 'alice', 'bob', 'trade1').ok).toBe(false)
  })
})
