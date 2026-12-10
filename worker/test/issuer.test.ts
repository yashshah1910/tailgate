import { describe, expect, it } from 'vitest'

import { bridgeOf, issuerOf, type MintInfo, riskyExtensions } from '../src/routes/token'

const XSTOCKS_MINT = '7pt9tkctJPK7PPNQJ77GKg8ZffSF6QxoMiCFYHxrtaCj'
const XSTOCKS_FREEZE = 'JDq14BWvqCRFNu1krb12bcRpbGtJZ1FLEakMw6FdxJNs'
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const mint = (over: Partial<MintInfo> = {}): MintInfo => ({
  decimals: 8,
  extensions: ['permanentDelegate', 'transferHook', 'tokenMetadata'],
  freezeAuthority: XSTOCKS_FREEZE,
  mintAuthority: XSTOCKS_MINT,
  program: TOKEN_2022,
  ...over,
})

describe('issuerOf', () => {
  it('recognises a real xStocks mint', () => {
    expect(issuerOf(mint())).toBe('xStocks')
  })

  it("can't be faked by naming the issuer as mint authority while keeping freeze", () => {
    expect(issuerOf(mint({ freezeAuthority: 'Attacker1111111111111111111111111111111111' }))).toBeNull()
  })

  it('needs the Token-2022 program', () => {
    expect(issuerOf(mint({ program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }))).toBeNull()
    expect(issuerOf(null)).toBeNull()
  })
})

describe('riskyExtensions', () => {
  it('keeps only the ones that let someone move, block, tax or freeze tokens', () => {
    const stranger = mint({ freezeAuthority: 'Attacker1111111111111111111111111111111111' })
    expect(riskyExtensions(stranger)).toEqual({ expected: [], unexpected: ['permanentDelegate', 'transferHook'] })
  })

  it("excuses only the issuer's own compliance controls, and still flags anything else", () => {
    expect(riskyExtensions(mint())).toEqual({ expected: ['permanentDelegate', 'transferHook'], unexpected: [] })
    const taxed = mint({ extensions: ['permanentDelegate', 'transferFeeConfig'] })
    expect(riskyExtensions(taxed)).toEqual({ expected: ['permanentDelegate'], unexpected: ['transferFeeConfig'] })
  })
})

describe('bridgeOf', () => {
  const WORMHOLE = 'BCD75RNBHrJJpW4dXVagL5mPjzRLnVZq4YirJdjEYMV7'
  const SPL = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
  const wrapped = (over: Partial<MintInfo> = {}) =>
    mint({ extensions: [], freezeAuthority: null, mintAuthority: WORMHOLE, program: SPL, ...over })

  it('recognises a Wormhole-wrapped token like WBTC', () => {
    expect(bridgeOf(wrapped())).toBe('Wormhole')
  })

  it('ignores a token that keeps a freeze authority, or lives in another program', () => {
    expect(bridgeOf(wrapped({ freezeAuthority: 'Attacker1111111111111111111111111111111111' }))).toBeNull()
    expect(bridgeOf(wrapped({ program: TOKEN_2022 }))).toBeNull()
    expect(bridgeOf(wrapped({ mintAuthority: 'Attacker1111111111111111111111111111111111' }))).toBeNull()
    expect(bridgeOf(null)).toBeNull()
  })
})
