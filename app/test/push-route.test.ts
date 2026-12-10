import { describe, expect, it, vi } from 'vitest'

vi.mock('expo-notifications', () => ({ AndroidImportance: {}, setNotificationHandler: () => undefined }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-constants', () => ({ default: {} }))
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('react-native-mmkv', () => ({
  createMMKV: () => ({ getString: () => undefined, remove: () => undefined, set: () => undefined }),
}))
vi.mock('@/features/api/api-client', () => ({ apiFetch: vi.fn() }))

describe('routeForNotification', () => {
  it('opens the sheet on the crewmate’s trade, ready to tail it', async () => {
    const { routeForNotification } = await import('@/features/push/push')
    expect(routeForNotification({ crewId: 'c1', side: 'buy', token: 'Mint1', tradeId: 't9' })).toEqual({
      params: { crew: 'c1', mint: 'Mint1', trade: 't9' },
      pathname: '/token/[mint]',
    })
    expect(routeForNotification({ side: 'sell', token: 'Mint1' })?.params).toEqual({ mint: 'Mint1', side: 'sell' })
    expect(routeForNotification({})).toBeNull()
  })

  it('carries the trade time, so a late tap opens a plain buy', async () => {
    const { routeForNotification } = await import('@/features/push/push')
    expect(routeForNotification({ at: 1700000000000, token: 'Mint1', tradeId: 't9' })?.params).toMatchObject({
      at: '1700000000000',
      trade: 't9',
    })
  })

  it("carries whose trade it was, so a buy they've since sold opens as a plain buy", async () => {
    const { routeForNotification } = await import('@/features/push/push')
    expect(routeForNotification({ token: 'Mint1', tradeId: 't9', wallet: 'W1' })?.params).toMatchObject({
      wallet: 'W1',
    })
  })
})
