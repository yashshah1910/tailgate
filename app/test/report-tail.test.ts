import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ answers: [] as (number | 'ok')[], calls: 0 }))
vi.mock('@/features/api/api-client', () => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      message: string,
    ) {
      super(message)
    }
  }
  return {
    ApiError,
    apiFetch: async () => {
      const a = api.answers[Math.min(api.calls++, api.answers.length - 1)]
      if (a !== 'ok') throw new ApiError(a!, 'nope')
      return { ok: true }
    },
  }
})

import { reportTail, reportTailResult } from '@/features/tail/report-tail'

beforeEach(() => {
  api.calls = 0
})

describe('reportTail', () => {
  it('retries while the swap is not indexed yet', async () => {
    api.answers = [503, 503, 'ok']
    expect(await reportTail('t', 'trade', 'sig', 4, 0)).toBe(true)
    expect(api.calls).toBe(3)
  })

  it('gives up at once on a final refusal', async () => {
    api.answers = [400]
    expect(await reportTail('t', 'trade', 'sig', 4, 0)).toBe(false)
    expect(api.calls).toBe(1)
  })

  it("passes on the server's reason for a refusal", async () => {
    api.answers = [400]
    expect(await reportTailResult('t', 'trade', 'sig', 4, 0)).toEqual({ ok: false, reason: 'nope' })
  })

  it('stops after its tries', async () => {
    api.answers = [503]
    expect(await reportTail('t', 'trade', 'sig', 3, 0)).toBe(false)
    expect(api.calls).toBe(3)
  })
})
