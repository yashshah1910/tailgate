import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useState } from 'react'
import { Text, View } from 'react-native'

import type { TokenSheet } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { buildSwap, getQuote, SOL_MINT, toInputAmount, USDC_MINT } from '@/features/tail/jupiter'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card, Segmented, SectionTitle } from '@/features/ui/components'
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

  const decimals = sheet.decimals ?? guessDecimals(quote.data, sheet)
  const outTokens = quote.data && decimals != null ? Number(quote.data.outAmount) / 10 ** decimals : null
  const impact = quote.data ? Number(quote.data.priceImpactPct) * 100 : null

  if (!isMainnet) {
    return (
      <Card>
        <Text className="text-sm" style={{ color: BRAND.muted }}>
          Tailing swaps on Solana mainnet. Switch the network to Mainnet in Me, Settings, Network.
        </Text>
      </Card>
    )
  }

  return (
    <View className="gap-3">
      <SectionTitle>Tail this move</SectionTitle>
      <Card className="gap-4">
        <View className="gap-2">
          <Text className="text-xs" style={{ color: BRAND.muted }}>
            Amount
          </Text>
          <Segmented
            onChange={(v) => setUsd(Number(v))}
            options={AMOUNTS.map((a) => ({ label: `$${a}`, value: String(a) }))}
            value={String(usd)}
          />
        </View>
        <View className="gap-2">
          <Text className="text-xs" style={{ color: BRAND.muted }}>
            Pay with
          </Text>
          <Segmented
            onChange={setPayWith}
            options={[
              { label: 'USDC', value: 'USDC' as const },
              { label: 'SOL', value: 'SOL' as const },
            ]}
            value={payWith}
          />
        </View>

        <View className="gap-1">
          {quote.isLoading ? (
            <Text className="text-sm" style={{ color: BRAND.muted }}>
              Getting a Jupiter quote…
            </Text>
          ) : quote.error ? (
            <Text className="text-sm" style={{ color: BRAND.warn }}>
              {formatError(quote.error)}
            </Text>
          ) : quote.data ? (
            <>
              <Text className="text-sm leading-5" style={{ color: BRAND.chalk }}>
                You get about{' '}
                <Text className="font-bold" style={{ color: BRAND.accent }}>
                  {outTokens != null ? formatAmount(outTokens) : '…'} {sheet.symbol}
                </Text>
                {' via '}
                {[...new Set(quote.data.routePlan.map((r) => r.swapInfo.label))].join(' and ')}
              </Text>
              <Text className="text-sm" style={{ color: impact != null && impact > 2 ? BRAND.warn : BRAND.muted }}>
                {`Price impact ${impact != null ? `${impact.toFixed(2)}%` : '—'}, max slippage ${SLIPPAGE_BPS / 100}%`}
              </Text>
            </>
          ) : null}
        </View>

        {tail.data ? (
          <View className="gap-2">
            <Text className="font-semibold" style={{ color: BRAND.up }}>
              Tailed. It will show in your crew&apos;s feed in a minute or two.
            </Text>
            <ActionButton
              icon="open-outline"
              label="View on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${tail.data}`)}
              size="sm"
              variant="secondary"
            />
          </View>
        ) : (
          <ActionButton
            disabled={!quote.data}
            label={tail.isPending ? 'Waiting for your wallet…' : `Tail ${formatUsd(usd)}`}
            loading={tail.isPending}
            onPress={() => tail.mutate()}
            size="lg"
          />
        )}
        {tail.error ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(tail.error)}
          </Text>
        ) : null}
        <Text className="text-xs leading-4" style={{ color: BRAND.muted }}>
          You review and sign every tail in your wallet. Tailgate never trades for you.
        </Text>
      </Card>
    </View>
  )
}

/** Fallback when the chain read failed: infer decimals from the quote and CoinGecko's price. */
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
