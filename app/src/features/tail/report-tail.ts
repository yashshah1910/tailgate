import { ApiError, apiFetch } from '@/features/api/api-client'

/**
 * Tells the server a tail landed, so crewmates see it on the ticket. The server checks the swap
 * on chain; while its RPC hasn't indexed it yet (503) this tries again a few times. Best effort:
 * the swap itself is already done, so a failure here only costs the "tailed" badge.
 */
export async function reportTail(
  token: string,
  tradeId: string,
  signature: string,
  tries = 4,
  waitMs = 3000,
  /** For a sale: the percent of your holding it sold. */
  share?: number,
) {
  for (let i = 0; i < tries; i++) {
    try {
      await apiFetch('/tails', { body: { share, signature, tradeId }, method: 'POST', token })
      return true
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 503) return false
      await new Promise((r) => setTimeout(r, waitMs))
    }
  }
  return false
}
