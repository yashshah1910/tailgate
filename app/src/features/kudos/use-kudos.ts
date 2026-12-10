import {
  address,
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

import { apiFetch } from '@/features/api/api-client'
import type { FeedItem } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useRequiredSession } from '@/features/session/session-provider'
import { confirmSignature } from '@/features/wallet/util/confirm-signature'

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
  const { client, cluster } = useAppCluster()
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const isMainnet = cluster.id === 'solana:mainnet'

  return useMutation({
    mutationFn: async (item: FeedItem) => {
      const account = wallet.account ?? (await wallet.connect())
      const {
        context: { slot: minContextSlot },
        value: latestBlockhash,
      } = await client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
      const signer = wallet.getTransactionSigner(account.address, minContextSlot)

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
      await confirmSignature(client, signature)

      return apiFetch<{ kudos: number; skr: boolean }>('/kudos', {
        body: { cluster: isMainnet ? 'mainnet' : 'devnet', signature, tradeId: item.id },
        token,
      })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['feed'] }),
  })
}
