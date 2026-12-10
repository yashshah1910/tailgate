import { describe, expect, it } from 'vitest'
import { digestHeadline, formatUsd, tradeHeadline } from '../src/push'

describe('tradeHeadline', () => {
  it('names the athlete, side, amount and token', () => {
    expect(tradeHeadline('maya.skr', { side: 'buy', volumeUsd: 48.2 }, 'BONK', true)).toBe('maya.skr bought $48 of BONK')
    expect(tradeHeadline('dan', { side: 'sell', volumeUsd: 1520 }, 'JUP', true)).toBe('dan sold $1.5k of JUP')
  })
  it('leaves the amount out in %-only mode', () => {
    expect(tradeHeadline('maya.skr', { side: 'buy', volumeUsd: 48 }, 'BONK', false)).toBe('maya.skr bought BONK')
  })
  it('keeps cents for small amounts', () => {
    expect(formatUsd(4.5)).toBe('$4.50')
  })
})

describe('digestHeadline', () => {
  const t = (side: 'buy' | 'sell', symbol: string) => ({ side, symbol, volumeUsd: 10 })
  it('reads one trade as itself', () => {
    expect(digestHeadline('dan', [t('buy', 'BONK')], true)).toBe('dan bought $10 of BONK')
  })
  it('rolls several into one push', () => {
    expect(digestHeadline('dan', [t('buy', 'BONK'), t('sell', 'JUP'), t('buy', 'WIF')], true)).toBe(
      'dan made 3 trades: bought BONK, sold JUP and 1 more',
    )
    expect(digestHeadline('dan', [t('buy', 'BONK'), t('sell', 'JUP')], false)).toBe('dan made 2 trades: bought BONK, sold JUP')
  })
})
