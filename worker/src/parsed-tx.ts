import { createSolanaRpc, type Signature } from '@solana/kit'

/**
 * A confirmed transaction, jsonParsed, whatever its version. Mainnet now carries version 1
 * transactions, which a request capped at version 0 can't read (it errors rather than returning
 * null); an RPC that doesn't know version 1 yet is asked again for version 0.
 */
export async function parsedTransaction(rpcUrl: string, signature: Signature): Promise<unknown> {
  const rpc = createSolanaRpc(rpcUrl)
  const read = (maxSupportedTransactionVersion: 0 | 1) =>
    rpc.getTransaction(signature, { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion }).send()
  try {
    return await read(1)
  } catch {
    return await read(0)
  }
}
