import { describe, expect, it } from 'vitest'

import { exitAlerts, unseenAlerts } from '@/features/push/exit-alerts'
import type { MyTail, MyTails, PracticeTail } from '@/features/tail/tail-report'

const NOW = Date.parse('2026-12-11T12:00:00Z')
const token = { address: 'Mint1', imageUrl: null, name: 'Bonk', symbol: 'BONK' }
const leader = { name: 'Lucky Drifter', wallet: 'Lead1111111111111111111111111111111111111111' }

function tail(over: Partial<MyTail> = {}): MyTail {
  return {
    at: NOW - 5 * 3600_000,
    estimated: false,
    leader,
    leaderSellId: 'sell1',
    leaderSoldAt: NOW - 3600_000,
    resultPct: 12,
    side: 'buy',
    theirResultPct: 20,
    token,
    tradeId: 't1',
    youSold: false,
    ...over,
  }
}

function practice(over: Partial<PracticeTail> = {}): PracticeTail {
  return {
    at: NOW - 5 * 3600_000,
    leader,
    leaderSoldAt: NOW - 3600_000,
    resultPct: -3.7,
    theirResultPct: 4,
    token,
    tradeId: 'p1',
    ...over,
  }
}

const tally = { averagePct: null, paid: 0, scored: 0, tails: 0 }
const mine = (items: MyTail[], practised: PracticeTail[] = []): MyTails => ({
  items,
  leaders: [],
  practice: { items: practised, summary: tally },
  summary: tally,
})

describe('exitAlerts', () => {
  it('alerts when a trader you tailed sells while you still hold, opening the sale', () => {
    const [a] = exitAlerts(mine([tail()]), new Map(), NOW)
    expect(a?.title).toBe('Lucky Drifter sold BONK')
    expect(a?.data).toMatchObject({ exit: 1, side: 'sell', token: 'Mint1', tradeId: 'sell1' })
  })

  it("stays quiet once you sold, said you're holding, or it's old news", () => {
    expect(exitAlerts(mine([tail({ youSold: true })]), new Map(), NOW)).toEqual([])
    expect(exitAlerts(mine([tail()]), new Map([['Mint1', NOW]]), NOW)).toEqual([])
    expect(exitAlerts(mine([tail({ leaderSoldAt: NOW - 4 * 86_400_000 })]), new Map(), NOW)).toEqual([])
  })

  it('leaves real tails to the server when it pushes them, but still covers practice', () => {
    const alerts = exitAlerts(mine([tail()], [practice()]), new Map(), NOW, false)
    expect(alerts.map((a) => a.key)).toEqual([`practice:p1:${NOW - 3600_000}`])
    expect(alerts[0]?.body).toBe('They got out at +4.0%. Tap to see how your practice copy is doing.')
    expect(alerts[0]?.data).toEqual({ practice: 1 })
  })
})

describe('unseenAlerts', () => {
  it('posts each exit once', () => {
    const alerts = exitAlerts(mine([tail()], [practice()]), new Map(), NOW)
    const first = unseenAlerts(alerts, [])
    expect(first.fresh).toHaveLength(2)
    expect(unseenAlerts(alerts, first.remember).fresh).toEqual([])
  })
})
