import {
  address,
  type Address,
  appendTransactionMessageInstructions,
  assertIsTransactionMessageWithSingleSendingSigner,
  createTransactionMessage,
  getBase58Decoder,
  type Instruction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
} from '@solana/kit'
import { getAddMemoInstruction } from '@solana-program/memo'
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'

import { ApiError, apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { useAppCluster, useSolanaClient } from '@/features/cluster/data-access/cluster-provider'
import { clearPendingKudos, getPendingKudos, savePendingKudos } from '@/features/kudos/pending-kudos'
import { useRequiredSession } from '@/features/session/session-provider'
import { shortAddress } from '@/features/ui/format'
import { confirmSignature, TxExpiredError, TxFailedError } from '@/features/wallet/util/confirm-signature'

export const SKR_MINT = address('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3')
const SKR_DECIMALS = 6
export const KUDOS_SKR = 1

/**
 * Kudos is a real transaction signed in the wallet: a memo naming the trade, plus 1 SKR
 * to the trader on mainnet. On devnet it is the memo alone (practice mode).
 * The server checks the transaction on chain before counting it.
 */
export function useKudos() {
  const wallet = useMobileWallet()
  const { cluster } = useAppCluster()
  const client = useSolanaClient()
  const { athlete, token } = useRequiredSession()
  const queryClient = useQueryClient()
  const isMainnet = cluster.id === 'solana:mainnet'

  return useMutation({
    mutationFn: async (item: FeedItem) => {
      // A kudos sent earlier but never recorded: record that one, never send SKR again.
      const pending = getPendingKudos(item.id)
      const kudosCluster = pending?.cluster ?? (isMainnet ? 'mainnet' : 'devnet')
      if (pending && pending.cluster !== (isMainnet ? 'mainnet' : 'devnet'))
        throw new Error(`This kudos was sent on ${pending.cluster}. Switch back in Me, Network to finish it.`)
      const sent = pending
        ? {
            lastValidBlockHeight: pending.lastValidBlockHeight ? BigInt(pending.lastValidBlockHeight) : null,
            signature: pending.signature,
          }
        : await sendKudos(item)
      const { signature } = sent
      if (!pending)
        savePendingKudos(item.id, {
          at: Date.now(),
          cluster: kudosCluster,
          lastValidBlockHeight: sent.lastValidBlockHeight?.toString(),
          signature,
        })

      try {
        // An entry from an older build has no height; after 5 minutes any blockhash has expired.
        const legacyExpired = pending && !pending.lastValidBlockHeight && Date.now() - pending.at > 5 * 60_000
        await confirmSignature(client, signature, legacyExpired ? 0n : sent.lastValidBlockHeight)
      } catch (err) {
        // Failed or dropped: nothing was moved, so a fresh kudos is safe.
        if (err instanceof TxFailedError || err instanceof TxExpiredError) clearPendingKudos(item.id)
        throw err
      }
      try {
        const res = await apiFetch<{ kudos: number; skr: boolean; counted: boolean }>('/kudos', {
          body: { cluster: kudosCluster, signature, tradeId: item.id },
          token,
        })
        clearPendingKudos(item.id)
        return res
      } catch (err) {
        // The API saw the transaction and refused it for good (already given, not a kudos): stop retrying.
        if (err instanceof ApiError && [400, 404, 409].includes(err.status)) clearPendingKudos(item.id)
        throw err
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['feed'] }),
  })

  async function sendKudos(item: FeedItem) {
    const account = wallet.account ?? (await wallet.connect())
    // Kudos are credited to the signed-in athlete: SKR sent from another account would move and
    // never count.
    if (account.address.toString() !== athlete.wallet)
      throw new Error(
        `Your wallet is on a different account (${shortAddress(account.address.toString())}) than the one you signed in with. Switch to ${shortAddress(athlete.wallet)} in your wallet and tap again.`,
      )
    const {
      context: { slot: minContextSlot },
      value: latestBlockhash,
    } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
    const signer = wallet.getTransactionSigner(account.address, minContextSlot)
    if (!isMainnet) await ensureDevnetFee(client, account.address)

    const instructions: Instruction[] = [getAddMemoInstruction({ memo: `tailgate:kudos:${item.id}` })]
    if (isMainnet) {
      const recipient = address(item.athlete.wallet)
      const [source] = await findAssociatedTokenPda({
        mint: SKR_MINT,
        owner: account.address,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      })
      const [destination] = await findAssociatedTokenPda({
        mint: SKR_MINT,
        owner: recipient,
        tokenProgram: TOKEN_PROGRAM_ADDRESS,
      })
      instructions.push(
        getCreateAssociatedTokenIdempotentInstruction({
          ata: destination,
          mint: SKR_MINT,
          owner: recipient,
          payer: signer,
        }),
        getTransferCheckedInstruction({
          amount: BigInt(KUDOS_SKR * 10 ** SKR_DECIMALS),
          authority: signer,
          decimals: SKR_DECIMALS,
          destination,
          mint: SKR_MINT,
          source,
        }),
      )
    }

    const message = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(signer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
      (m) => appendTransactionMessageInstructions(instructions, m),
    )
    assertIsTransactionMessageWithSingleSendingSigner(message)
    const signature = getBase58Decoder().decode(await signAndSendTransactionMessageWithSigners(message))
    return { lastValidBlockHeight: latestBlockhash.lastValidBlockHeight as bigint | null, signature }
  }
}

/** A memo's fee, with room to spare. */
const DEVNET_FEE_LAMPORTS = 100_000n

/**
 * A practice kudos on devnet still pays a fee, and a new wallet has no devnet SOL. Devnet's RPC
 * faucet is closed, so say where to get some before the wallet opens on a transaction that would fail.
 */
async function ensureDevnetFee(client: ReturnType<typeof useSolanaClient>, owner: Address) {
  const { value } = await client.rpc.getBalance(owner, { commitment: 'confirmed' }).send()
  if (value < DEVNET_FEE_LAMPORTS)
    throw new Error(
      'A practice kudos needs a little devnet SOL for its fee. Get some free at faucet.solana.com, then tap Kudos again.',
    )
}
