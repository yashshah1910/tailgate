import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useEffect, useState } from 'react'
import { Alert, Text, View } from 'react-native'

import type { TokenSheet } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { assertCanPay } from '@/features/tail/can-pay'
import { buildSwap, getQuote, type JupiterQuote, SOL_MINT, toInputAmount, USDC_MINT } from '@/features/tail/jupiter'
import { BRAND } from '@/features/ui/brand'
import { ActionButton, Card, Segmented, SectionTitle } from '@/features/ui/components'
import { formatAmount, formatUsd } from '@/features/ui/format'
import { clearPendingTail, getPendingTail, savePendingTail } from '@/features/tail/pending-tail'
import { isQuoteStale, newPendingTail, type PendingTail, quoteWorsened } from '@/features/tail/tail-rules'
import {
  confirmSignature,
  TxExpiredError,
  TxFailedError,
  TxPendingError,
} from '@/features/wallet/util/confirm-signature'
import { formatError } from '@/features/wallet/util/format-error'

const AMOUNTS = [5, 10, 25, 50]
const SLIPPAGE_BPS = 100
/** A quote older than this is refreshed before signing. */
const MAX_QUOTE_AGE_MS = 25_000
/** Above this price impact the user confirms; above the block level the tail is refused. */
const CONFIRM_IMPACT_PCT = 5
const BLOCK_IMPACT_PCT = 15

/** Follow a crewmate's move: Jupiter quote, then sign and send in the wallet. Never automatic. */
export function TailPanel({ sheet }: { sheet: TokenSheet }) {
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const queryClient = useQueryClient()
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

  const quoteKey = ['jup-quote', sheet.address, payWith, usd]
  const tail = useMutation({
    // Signs the quote on screen. A stale one is refreshed first, and if the new one gives
    // noticeably less, the user sees it before anything is signed.
    mutationFn: async (shown: JupiterQuote) => {
      const account = wallet.account ?? (await wallet.connect())
      await assertCanPay(client, account.address.toString(), payWith, BigInt(shown.inAmount))
      let q = shown
      if (isQuoteStale(quote.dataUpdatedAt, MAX_QUOTE_AGE_MS)) {
        q = await getQuote({
          amount: amount!,
          inputMint: payWith === 'USDC' ? USDC_MINT : SOL_MINT,
          outputMint: sheet.address,
          slippageBps: SLIPPAGE_BPS,
        })
        if (quoteWorsened(shown.outAmount, q.outAmount)) {
          queryClient.setQueryData(quoteKey, q)
          throw new Error('The price moved since this quote. Check the new amount and tap again.')
        }
      }
      const { lastValidBlockHeight, swapTransaction } = await buildSwap(q, account.address.toString())
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(swapTransaction))
      const slot = await client.rpc.getSlot({ commitment: 'confirmed' }).send()
      const signature = getBase58Decoder().decode(await wallet.signAndSendTransaction(tx, slot))
      const sent = newPendingTail(signature, lastValidBlockHeight)
      savePendingTail(sheet.address, sent)
      setInFlight(sent)
      return settle(sent)
    },
  })

  // A swap sent earlier (maybe before the app was closed) that hasn't settled: keep checking it.
  const [inFlight, setInFlight] = useState<PendingTail | null>(() => getPendingTail(sheet.address))
  const resume = useMutation({ mutationFn: (sent: PendingTail) => settle(sent) })
  useEffect(() => {
    if (inFlight && !tail.isPending && resume.isIdle) resume.mutate(inFlight)
    // Only on mount: a swap sent from this screen is already being settled by `tail`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Waits for a sent swap to land or provably drop. Only then may the user tail again. */
  async function settle(sent: PendingTail) {
    try {
      await confirmSignature(client, sent.signature, BigInt(sent.lastValidBlockHeight))
    } catch (err) {
      if (err instanceof TxFailedError || err instanceof TxExpiredError) {
        clearPendingTail(sheet.address)
        setInFlight(null)
      }
      throw err
    }
    clearPendingTail(sheet.address)
    setInFlight(null)
    return sent.signature
  }
  const done = tail.data ?? resume.data
  const settleError = [tail.error, resume.error].find((e) => e instanceof TxPendingError)

  const decimals = sheet.decimals ?? guessDecimals(quote.data, sheet)
  const outTokens = quote.data && decimals != null ? Number(quote.data.outAmount) / 10 ** decimals : null
  const impact = quote.data ? Number(quote.data.priceImpactPct) * 100 : null
  const tooThin = impact != null && impact > BLOCK_IMPACT_PCT
  // A token flagged as a honeypot can't be sold back: never help anyone buy one.
  const honeypot = sheet.safety.honeypot === 'yes'
  const blocked = tooThin || honeypot

  if (!isMainnet) {
    return (
      <Card>
        <Text className="text-sm" style={{ color: BRAND.graphite }}>
          Tailing swaps on Solana mainnet. Switch the network to Mainnet in Me, Network.
        </Text>
      </Card>
    )
  }

  return (
    <View className="gap-3">
      <SectionTitle>Tail this move</SectionTitle>
      <Card className="gap-4">
        {honeypot ? (
          <Text className="text-sm font-semibold leading-5" style={{ color: BRAND.down }}>
            CoinGecko flags this token as a honeypot: buyers may not be able to sell it. Tailgate won&apos;t tail it.
          </Text>
        ) : null}
        <View className="gap-2">
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
            Amount
          </Text>
          <Segmented
            onChange={(v) => setUsd(Number(v))}
            options={AMOUNTS.map((a) => ({ label: `$${a}`, value: String(a) }))}
            value={String(usd)}
          />
        </View>
        <View className="gap-2">
          <Text className="text-xs" style={{ color: BRAND.graphite }}>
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
            <Text className="text-sm" style={{ color: BRAND.graphite }}>
              Getting a Jupiter quote…
            </Text>
          ) : quote.error ? (
            <Text className="text-sm" style={{ color: BRAND.warn }}>
              {formatError(quote.error)}
            </Text>
          ) : quote.data ? (
            <>
              <Text className="text-sm leading-5" style={{ color: BRAND.ink }}>
                You get about{' '}
                <Text className="font-bold" style={{ color: BRAND.accent }}>
                  {outTokens != null ? formatAmount(outTokens) : '…'} {sheet.symbol}
                </Text>
                {' via '}
                {[...new Set(quote.data.routePlan.map((r) => r.swapInfo.label))].join(' and ')}
              </Text>
              <Text className="text-sm" style={{ color: impact != null && impact > 2 ? BRAND.warn : BRAND.graphite }}>
                {`Price impact ${impact != null ? `${impact.toFixed(2)}%` : '—'}, max slippage ${SLIPPAGE_BPS / 100}%`}
              </Text>
            </>
          ) : null}
        </View>

        {inFlight && !done ? (
          <View className="gap-2">
            <Text className="font-semibold" style={{ color: BRAND.ink }}>
              {settleError
                ? 'Your tail was sent but is not confirmed yet. Check it on Solscan before trying again.'
                : 'Your tail is on its way. Confirming on Solana…'}
            </Text>
            <ActionButton
              icon="open-outline"
              label="View on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${inFlight.signature}`)}
              size="sm"
              variant="secondary"
            />
            {settleError ? (
              <ActionButton
                label="Check again"
                loading={resume.isPending}
                onPress={() => resume.mutate(inFlight)}
                size="sm"
                variant="secondary"
              />
            ) : null}
          </View>
        ) : done ? (
          <View className="gap-2">
            <Text className="font-semibold" style={{ color: BRAND.up }}>
              Tailed. It will show in your crew&apos;s feed in a minute or two.
            </Text>
            <ActionButton
              icon="open-outline"
              label="View on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${done}`)}
              size="sm"
              variant="secondary"
            />
          </View>
        ) : (
          <ActionButton
            disabled={!quote.data || blocked}
            label={
              tail.isPending
                ? 'Waiting for your wallet…'
                : honeypot
                  ? 'Flagged as a honeypot'
                  : tooThin
                    ? `Price impact ${impact!.toFixed(1)}% is too high`
                    : `Tail ${formatUsd(usd)}`
            }
            loading={tail.isPending}
            onPress={() => {
              const shown = quote.data
              if (!shown) return
              // Each warning asks once; the tail goes ahead only after all of them.
              const warnings: { title: string; body: string }[] = []
              if (sheet.safety.freezeAuthorityRevoked === false)
                warnings.push({
                  body: "Its creator can still freeze anyone's tokens, so you might not be able to sell.",
                  title: 'This token can be frozen',
                })
              if (impact != null && impact > CONFIRM_IMPACT_PCT)
                warnings.push({
                  body: 'The pool is thin for this amount, so you pay noticeably more than the chart shows. Try a smaller amount, or go ahead.',
                  title: `This moves the price ${impact.toFixed(1)}%`,
                })
              const ask = (i: number) => {
                const w = warnings[i]
                if (!w) return tail.mutate(shown)
                Alert.alert(w.title, w.body, [
                  { style: 'cancel', text: 'Cancel' },
                  { onPress: () => ask(i + 1), text: 'Tail anyway' },
                ])
              }
              ask(0)
            }}
            size="lg"
          />
        )}
        {tail.error && !(tail.error instanceof TxPendingError) ? (
          <Text className="text-sm" style={{ color: BRAND.down }}>
            {formatError(tail.error)}
          </Text>
        ) : null}
        <Text className="text-xs leading-4" style={{ color: BRAND.graphite }}>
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
