import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { Button } from 'heroui-native/button'
import { Spinner } from 'heroui-native/spinner'
import { useState } from 'react'
import { Text, View } from 'react-native'

import type { TokenSheet } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { buildSwap, getQuote, SOL_MINT, toInputAmount, USDC_MINT } from '@/features/tail/jupiter'
import { BRAND } from '@/features/ui/brand'
import { Card, Pill } from '@/features/ui/components'
import { formatAmount, formatUsd } from '@/features/ui/format'
import { confirmSignature } from '@/features/wallet/util/confirm-signature'
import { formatError } from '@/features/wallet/util/format-error'

const AMOUNTS = [5, 10, 25, 50]
const SLIPPAGE_BPS = 100

/** Follow a crewmate's move: Jupiter quote, then sign and send in the wallet. Never automatic. */
export function TailPanel({ sheet }: { sheet: TokenSheet }) {
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const [usd, setUsd] = useState(10)
  const [payWith, setPayWith] = useState<'USDC' | 'SOL'>('USDC')
  const amount = toInputAmount(usd, payWith, sheet.solPriceUsd)
  const isMainnet = cluster.id === 'solana:mainnet'

  const quote = useQuery({
    enabled: isMainnet && amount != null,
    queryFn: () =>
      getQuote({
        amount: amount!,
        inputMint: payWith === 'USDC' ? USDC_MINT : SOL_MINT,
        outputMint: sheet.address,
        slippageBps: SLIPPAGE_BPS,
      }),
    queryKey: ['jup-quote', sheet.address, payWith, usd],
    refetchInterval: 20_000,
    retry: false,
  })

  const tail = useMutation({
    mutationFn: async () => {
      const account = wallet.account ?? (await wallet.connect())
      const q = await getQuote({
        amount: amount!,
        inputMint: payWith === 'USDC' ? USDC_MINT : SOL_MINT,
        outputMint: sheet.address,
        slippageBps: SLIPPAGE_BPS,
      })
      const { swapTransaction } = await buildSwap(q, account.address.toString())
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(swapTransaction))
      const slot = await client.rpc.getSlot({ commitment: 'confirmed' }).send()
      const signature = getBase58Decoder().decode(await wallet.signAndSendTransaction(tx, slot))
      await confirmSignature(client, signature)
      return signature
    },
  })

  const decimals = guessDecimals(quote.data, sheet)
  const outTokens = quote.data && decimals != null ? Number(quote.data.outAmount) / 10 ** decimals : null
  const impact = quote.data ? Number(quote.data.priceImpactPct) * 100 : null

  if (!isMainnet) {
    return (
      <Card>
        <Text className="text-sm text-neutral-400">
          Tailing swaps on Solana mainnet. Switch the cluster to Mainnet in Me → Settings.
        </Text>
      </Card>
    )
  }

  return (
    <Card className="gap-4">
      <Text className="text-base font-bold text-white">Tail this move</Text>
      <View className="flex-row flex-wrap gap-2">
        {AMOUNTS.map((a) => (
          <Pill active={a === usd} key={a} label={`$${a}`} onPress={() => setUsd(a)} />
        ))}
      </View>
      <View className="flex-row gap-2">
        {(['USDC', 'SOL'] as const).map((p) => (
          <Pill active={p === payWith} key={p} label={`Pay with ${p}`} onPress={() => setPayWith(p)} />
        ))}
      </View>

      <View className="gap-1">
        {quote.isLoading ? (
          <Text className="text-sm text-neutral-400">Getting a Jupiter quote…</Text>
        ) : quote.error ? (
          <Text className="text-sm text-amber-400">{formatError(quote.error)}</Text>
        ) : quote.data ? (
          <>
            <Text className="text-sm text-neutral-300">
              You get about{' '}
              <Text className="font-bold text-white">
                {outTokens != null ? formatAmount(outTokens) : '…'} {sheet.symbol}
              </Text>
              {' via '}
              {quote.data.routePlan.map((r) => r.swapInfo.label).join(' → ')}
            </Text>
            <Text className="text-sm" style={{ color: impact != null && impact > 2 ? '#FBBF24' : BRAND.muted }}>
              Price impact {impact != null ? `${impact.toFixed(2)}%` : '—'} · max slippage {SLIPPAGE_BPS / 100}%
            </Text>
          </>
        ) : null}
      </View>

      {tail.data ? (
        <View className="gap-2">
          <Text className="font-semibold" style={{ color: BRAND.up }}>
            Tailed. It will show in your crew&apos;s feed in a minute or two.
          </Text>
          <Button
            onPress={() => void Linking.openURL(`https://solscan.io/tx/${tail.data}`)}
            size="sm"
            variant="secondary"
          >
            <Button.Label>View on Solscan</Button.Label>
          </Button>
        </View>
      ) : (
        <Button isDisabled={!quote.data || tail.isPending} onPress={() => tail.mutate()} size="lg">
          {tail.isPending ? (
            <Spinner color="white" size="sm" />
          ) : (
            <Button.Label>{`Tail ${formatUsd(usd)}`}</Button.Label>
          )}
        </Button>
      )}
      {tail.error ? <Text className="text-sm text-red-400">{formatError(tail.error)}</Text> : null}
      <Text className="text-xs text-neutral-500">
        You review and sign every tail in your wallet. Tailgate never trades for you.
      </Text>
    </Card>
  )
}

/** Jupiter returns raw units; infer decimals from the quote and CoinGecko's price. */
function guessDecimals(
  quote: { inAmount: string; outAmount: string; inputMint: string } | undefined,
  sheet: TokenSheet,
) {
  if (!quote || !sheet.priceUsd) return null
  const inUsd =
    quote.inputMint === USDC_MINT
      ? Number(quote.inAmount) / 1e6
      : (Number(quote.inAmount) / 1e9) * (sheet.solPriceUsd ?? 0)
  const tokens = inUsd / sheet.priceUsd
  if (!(tokens > 0)) return null
  return Math.round(Math.log10(Number(quote.outAmount) / tokens))
}
