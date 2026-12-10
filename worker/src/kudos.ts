export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
/** 1 SKR (6 decimals): the price of a kudos. Dust transfers don't count. */
export const KUDOS_MIN_BASE_UNITS = 1_000_000n

export function kudosMemo(tradeId: string) {
  return `tailgate:kudos:${tradeId}`
}

interface ParsedInstruction {
  program?: string
  parsed?: unknown
}

export interface ParsedTx {
  meta: {
    err: unknown
    postTokenBalances?: { accountIndex: number; mint: string; owner?: string }[]
  } | null
  transaction: {
    message: {
      accountKeys: { pubkey: string; signer: boolean }[]
      instructions: ParsedInstruction[]
    }
  }
}

/**
 * Checks that a confirmed transaction is a kudos from `from` for `tradeId`:
 * it succeeded, `from` signed it, and it carries the kudos memo.
 * Reports whether it also moved SKR into a token account owned by `to`.
 */
export function checkKudosTx(tx: ParsedTx | null, from: string, to: string, tradeId: string) {
  if (!tx) return { ok: false as const, reason: 'Transaction not found yet.' }
  if (tx.meta?.err) return { ok: false as const, reason: 'Transaction failed.' }
  const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => String(k.pubkey))
  if (!signers.includes(from)) return { ok: false as const, reason: 'Not signed by you.' }
  const ixs = tx.transaction.message.instructions
  const hasMemo = ixs.some((ix) => ix.program === 'spl-memo' && ix.parsed === kudosMemo(tradeId))
  if (!hasMemo) return { ok: false as const, reason: 'Kudos memo missing.' }
  // SKR counts only if it landed in a token account owned by the trader.
  const keys = tx.transaction.message.accountKeys.map((k) => String(k.pubkey))
  const ownerOf = (account: string | undefined) => {
    const i = account ? keys.indexOf(account) : -1
    return tx.meta?.postTokenBalances?.find((b) => b.accountIndex === i && b.mint === SKR_MINT)?.owner
  }
  const skr = ixs.some((ix) => {
    if (ix.program !== 'spl-token' || typeof ix.parsed !== 'object' || ix.parsed == null) return false
    const p = ix.parsed as {
      type?: string
      info?: { mint?: string; authority?: string; destination?: string; tokenAmount?: { amount?: string } }
    }
    let amount = 0n
    try {
      amount = BigInt(p.info?.tokenAmount?.amount ?? '0')
    } catch {
      return false
    }
    return (
      p.type === 'transferChecked' &&
      p.info?.mint === SKR_MINT &&
      p.info.authority === from &&
      amount >= KUDOS_MIN_BASE_UNITS &&
      ownerOf(p.info.destination) === to
    )
  })
  return { ok: true as const, skr }
}
