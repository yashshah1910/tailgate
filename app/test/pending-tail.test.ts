import { describe, expect, it, vi } from 'vitest'

// MMKV is native; an in-memory map stands in for it.
vi.mock('react-native-mmkv', () => {
  const data = new Map<string, string>()
  return {
    createMMKV: () => ({
      getString: (k: string) => data.get(k),
      remove: (k: string) => data.delete(k),
      set: (k: string, v: string) => data.set(k, v),
    }),
  }
})

const { claimTail, clearPendingTail, getPendingTail, releaseTailClaim, savePendingTail } =
  await import('@/features/tail/pending-tail')

const record = { at: 1, lastValidBlockHeight: '10', owner: 'me', signature: '' }

describe('claimTail', () => {
  it('lets only the first of two taps through, until it is released', () => {
    expect(claimTail('me:TOK')).toBe(true)
    expect(claimTail('me:TOK')).toBe(false)
    releaseTailClaim('me:TOK')
    expect(claimTail('me:TOK')).toBe(true)
    releaseTailClaim('me:TOK')
  })

  it('stays refused while a sent tail is still pending', () => {
    savePendingTail('me:TOK', record)
    expect(claimTail('me:TOK')).toBe(false)
    clearPendingTail('me:TOK')
    expect(claimTail('me:TOK')).toBe(true)
    releaseTailClaim('me:TOK')
  })

  it('keeps each wallet on this phone apart', () => {
    savePendingTail('me:TOK', record)
    expect(getPendingTail('friend:TOK')).toBeNull()
    expect(claimTail('friend:TOK')).toBe(true)
    releaseTailClaim('friend:TOK')
    clearPendingTail('me:TOK')
  })
})
