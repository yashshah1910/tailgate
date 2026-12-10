export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'

export function kudosMemo(tradeId: string) {
  return `tailgate:kudos:${tradeId}`
}

interface ParsedInstruction {
  program?: string
  parsed?: unknown
}

export interface ParsedTx {
  meta: { err: unknown } | null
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
 * Reports whether it also moved SKR to `to`.
 */
export function checkKudosTx(tx: ParsedTx | null, from: string, to: string, tradeId: string) {
  if (!tx) return { ok: false as const, reason: 'Transaction not found yet.' }
  if (tx.meta?.err) return { ok: false as const, reason: 'Transaction failed.' }
  const signers = tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => String(k.pubkey))
  if (!signers.includes(from)) return { ok: false as const, reason: 'Not signed by you.' }
  const ixs = tx.transaction.message.instructions
  const hasMemo = ixs.some((ix) => ix.program === 'spl-memo' && ix.parsed === kudosMemo(tradeId))
  if (!hasMemo) return { ok: false as const, reason: 'Kudos memo missing.' }
  const skr = ixs.some((ix) => {
    if (ix.program !== 'spl-token' || typeof ix.parsed !== 'object' || ix.parsed == null) return false
    const p = ix.parsed as { type?: string; info?: { mint?: string; authority?: string } }
    return p.type === 'transferChecked' && p.info?.mint === SKR_MINT && p.info.authority === from
  })
  return { ok: true as const, skr, to }
}
