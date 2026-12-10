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
  return (await reportTailResult(token, tradeId, signature, tries, waitMs, share)).ok
}

/**
 * The same, with the server's reason when it refused (e.g. the price had run 30% from theirs),
 * so the panel can say why a swap wasn't counted. No reason when it couldn't be reached.
 */
export async function reportTailResult(
  token: string,
  tradeId: string,
  signature: string,
  tries = 4,
  waitMs = 3000,
  share?: number,
): Promise<{ ok: boolean; reason?: string }> {
  for (let i = 0; i < tries; i++) {
    try {
      await apiFetch('/tails', { body: { share, signature, tradeId }, method: 'POST', token })
      return { ok: true }
    } catch (err) {
      if (!(err instanceof ApiError)) return { ok: false }
      if (err.status !== 503) return { ok: false, reason: err.status === 400 ? err.message : undefined }
      await new Promise((r) => setTimeout(r, waitMs))
    }
  }
  return { ok: false }
}
