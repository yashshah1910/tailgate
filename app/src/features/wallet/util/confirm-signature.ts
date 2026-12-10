import type { Signature } from '@solana/kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

/** Polls until the cluster confirms the signature, it fails, or ~45 s pass. */
export async function confirmSignature(client: SolanaClient, signature: string) {
  for (let i = 0; i < 30; i++) {
    const { value } = await client.rpc.getSignatureStatuses([signature as Signature]).send()
    const status = value[0]
    if (status?.err) throw new Error('The transaction failed on chain.')
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return
    await new Promise((r) => setTimeout(r, 1500))
  }
  throw new Error('Sent, but not confirmed yet. Check the explorer in a minute.')
}
