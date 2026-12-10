import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'

import type { TokenSheet } from '@/features/api/api-types'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useRequiredSession } from '@/features/session/session-provider'
import { reportTail } from '@/features/tail/report-tail'
import { assertCanPay, assertCanSell, tokenBalance } from '@/features/tail/can-pay'
import { buildSwap, getQuote, type JupiterQuote, SOL_MINT, toInputAmount, USDC_MINT } from '@/features/tail/jupiter'
import { BRAND } from '@/features/ui/brand'
import { confirmAction } from '@/features/ui/confirm-sheet'
import { ActionButton, Card, Segmented, SectionTitle } from '@/features/ui/components'
import { displaySymbol, formatAmount, formatUsd, groupDigits } from '@/features/ui/format'
import { clearPendingTail, getPendingTail, savePendingTail } from '@/features/tail/pending-tail'
import {
  isQuoteStale,
  type PendingTail,
  quoteWorsened,
  signingTail,
  slippageBps,
  estimatedImpactPct,
  tailMode,
  walletSentNothing,
} from '@/features/tail/tail-rules'
import { buyBlock, CONFIRM_IMPACT_PCT, safetyFlags, UNVETTED_POOL_USD } from '@/features/token/safety'
import {
  confirmSignature,
  TxExpiredError,
  TxFailedError,
  TxPendingError,
  findTokenTxSince,
  TxNotSentError,
  TxUnknownError,
  waitForBlockhashExpiry,
} from '@/features/wallet/util/confirm-signature'
import { formatError } from '@/features/wallet/util/format-error'

const AMOUNTS = [5, 10, 25, 50]
const SHARES = [25, 50, 100]
/** A quote older than this is refreshed before signing. */
const MAX_QUOTE_AGE_MS = 25_000

/**
 * Follow a crewmate's move through Jupiter, signed in the user's wallet. Never automatic.
 * A buy is tailed by buying. A sell is tailed by selling what you hold; with none, you can only buy.
 */
export function TailPanel({
  sheet,
  side = 'buy',
  tradeId,
}: {
  sheet: TokenSheet
  side?: 'buy' | 'sell'
  /** The crewmate's trade being followed, so the feed can show who tailed it. */
  tradeId?: string
}) {
  const { token } = useRequiredSession()
  const wallet = useMobileWallet()
  const { client, cluster } = useAppCluster()
  const queryClient = useQueryClient()
  const isMainnet = cluster.id === 'solana:mainnet'
  const owner = wallet.account?.address.toString()
  const symbol = displaySymbol(sheet.symbol) ?? 'this token'

  const holding = useQuery({
    enabled: isMainnet && side === 'sell' && !!owner,
    queryFn: () => tokenBalance(client, owner!, sheet.address),
    queryKey: ['holding', sheet.address, owner],
  })
  const held = holding.data?.amount ?? 0n
  // Fixed once the user taps, so a balance refresh mid-tail (or after selling it all) can't
  // turn a sell into a buy offer or change the wording of the result.
  const [locked, setLocked] = useState<'buy' | 'sell' | null>(null)
  const mode = locked ?? tailMode(side, { amount: holding.data?.amount, status: holding.status }, !!owner)
  const tradeMode = mode === 'buy' || mode === 'sell' ? mode : null

  const [usd, setUsd] = useState(10)
  const [share, setShare] = useState(50)
  const [coin, setCoin] = useState<'USDC' | 'SOL'>('USDC')
  const coinMint = coin === 'USDC' ? USDC_MINT : SOL_MINT
  const amount =
    tradeMode === 'buy'
      ? toInputAmount(usd, coin, sheet.solPriceUsd)
      : tradeMode === 'sell'
        ? (held * BigInt(share)) / 100n || null
        : null
  const inputMint = tradeMode === 'sell' ? sheet.address : coinMint
  const outputMint = tradeMode === 'sell' ? coinMint : sheet.address
  const slippage = slippageBps(sheet.pool?.reserveUsd)
  const quoteKey = ['jup-quote', inputMint, outputMint, String(amount), slippage]
  const fetchQuote = () => getQuote({ amount: amount!, inputMint, outputMint, slippageBps: slippage })

  const quote = useQuery({
    enabled: isMainnet && amount != null,
    queryFn: fetchQuote,
    queryKey: quoteKey,
    refetchInterval: 20_000,
    retry: false,
  })

  // A swap sent earlier (maybe before the app was closed) that hasn't settled: keep checking it.
  const [inFlight, setInFlight] = useState<PendingTail | null>(() => getPendingTail(sheet.address))

  const tail = useMutation({
    // Signs the quote on screen. A stale one is refreshed first, and if the new one gives
    // noticeably less, the user sees it before anything is signed.
    mutationFn: async (shown: JupiterQuote) => {
      // One tail at a time: a double tap, or a second panel, must not open the wallet twice.
      if (getPendingTail(sheet.address)) throw new Error('Your last tail of this token is still going through.')
      const account = wallet.account ?? (await wallet.connect())
      const me = account.address.toString()
      if (tradeMode === 'buy') await assertCanPay(client, me, coin, BigInt(shown.inAmount))
      else await assertCanSell(client, me, sheet.address, BigInt(shown.inAmount))
      let q = shown
      if (isQuoteStale(quote.dataUpdatedAt, MAX_QUOTE_AGE_MS)) {
        q = await fetchQuote()
        if (quoteWorsened(shown.outAmount, q.outAmount)) {
          queryClient.setQueryData(quoteKey, q)
          throw new Error('The price moved since this quote. Check the new amount and tap again.')
        }
      }
      const { lastValidBlockHeight, swapTransaction } = await buildSwap(q, me)
      const tx = getTransactionDecoder().decode(getBase64Encoder().encode(swapTransaction))
      const slot = await client.rpc.getSlot({ commitment: 'confirmed' }).send()
      // Recorded before the wallet opens: if the app dies in there, the next visit still knows a
      // swap may be out, and blocks another until its blockhash has expired.
      const signing = signingTail(lastValidBlockHeight, me, {
        minSlot: slot,
        mode: tradeMode ?? undefined,
        // Only a move in the trade's own direction counts as tailing it: buying after their sell doesn't.
        tradeId: tradeMode === side ? tradeId : undefined,
      })
      savePendingTail(sheet.address, signing)
      setInFlight(signing)
      let signature: string
      try {
        signature = getBase58Decoder().decode(await wallet.signAndSendTransaction(tx, slot))
      } catch (err) {
        if (walletSentNothing(err)) {
          clearPendingTail(sheet.address)
          setInFlight(null)
          throw err
        }
        // Not a clear "no": it may have been sent. Wait out the blockhash before allowing another.
        return settle(signing)
      }
      const sent: PendingTail = { ...signing, signature }
      savePendingTail(sheet.address, sent)
      setInFlight(sent)
      return settle(sent)
    },
    // Unlocked again on a failure, so the panel follows the balance once more; a swap still going
    // through keeps the lock until it settles.
    onError: (err) => {
      if (!(err instanceof TxPendingError)) setLocked(null)
    },
    onMutate: () => setLocked(tradeMode),
    onSuccess: ({ signature, tradeId: followed }) => landed(signature, followed),
  })

  const resume = useMutation({
    mutationFn: (sent: PendingTail) => settle(sent),
    // The record carries the trade it follows, so a tail confirmed later is still reported.
    onSuccess: ({ signature, tradeId: followed }) => landed(signature, followed),
  })

  /** A tail confirmed: refresh what you hold, and let the crew see you followed the move. */
  function landed(signature: string, followed: string | undefined) {
    void queryClient.invalidateQueries({ queryKey: ['holding', sheet.address] })
    if (followed && signature)
      void reportTail(token, followed, signature).then(() => queryClient.invalidateQueries({ queryKey: ['feed'] }))
  }
  useEffect(() => {
    if (inFlight && !tail.isPending && resume.isIdle) resume.mutate(inFlight)
    // Only on mount: a swap sent from this screen is already being settled by `tail`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Waits for a sent swap to land or provably drop. Only then may the user tail again. */
  async function settle(sent: PendingTail) {
    try {
      if (!sent.signature) {
        // We never got the signature back. Once the blockhash expires nothing more can land, so
        // the wallet's own history says whether it went out.
        await waitForBlockhashExpiry(client, BigInt(sent.lastValidBlockHeight))
        const found =
          sent.owner && sent.minSlot
            ? await findTokenTxSince(client, sent.owner, sheet.address, BigInt(sent.minSlot)).catch(() => undefined)
            : undefined
        clearPendingTail(sheet.address)
        setInFlight(null)
        if (found) return { mode: sent.mode, signature: found, tradeId: sent.tradeId }
        throw found === null ? new TxNotSentError() : new TxUnknownError()
      }
      await confirmSignature(client, sent.signature, BigInt(sent.lastValidBlockHeight))
    } catch (err) {
      if (
        err instanceof TxFailedError ||
        err instanceof TxExpiredError ||
        err instanceof TxUnknownError ||
        err instanceof TxNotSentError
      ) {
        clearPendingTail(sheet.address)
        setInFlight(null)
      }
      throw err
    }
    clearPendingTail(sheet.address)
    setInFlight(null)
    return { mode: sent.mode, signature: sent.signature, tradeId: sent.tradeId }
  }
  const done = tail.data ?? resume.data
  const settleError = [tail.error, resume.error].find((e) => e instanceof TxPendingError)
  const shownError = [tail.error, resume.error].find((e) => e && !(e instanceof TxPendingError))

  // The mint's decimals: from the chain read, else your token account, else inferred from a buy quote.
  const decimals =
    sheet.decimals ?? holding.data?.decimals ?? (tradeMode === 'buy' ? guessDecimals(quote.data, sheet) : null)
  const outAmount = quote.data
    ? tradeMode !== 'sell'
      ? decimals != null
        ? `${formatAmount(Number(quote.data.outAmount) / 10 ** decimals)} ${symbol}`
        : `… ${symbol}`
      : coin === 'USDC'
        ? formatUsd(Number(quote.data.outAmount) / 1e6)
        : `${formatAmount(Number(quote.data.outAmount) / 1e9)} SOL`
    : null
  const quotedImpact = quote.data ? Number(quote.data.priceImpactPct) * 100 : null
  // Jupiter's own figure can read near zero on a thin pool, so the confirm step also compares what
  // the tokens are worth at the market price with what goes in. Only with decimals read from the
  // chain (an inferred figure would make the estimate circular), and it only ever asks, never
  // blocks: CoinGecko's price can lag the pool either way.
  const trustedDecimals = sheet.decimals ?? holding.data?.decimals ?? null
  const feltImpact =
    tradeMode === 'buy' && quote.data && trustedDecimals != null
      ? estimatedImpactPct(usd, Number(quote.data.outAmount) / 10 ** trustedDecimals, sheet.priceUsd)
      : null
  const impact =
    quotedImpact == null ? feltImpact : feltImpact == null ? quotedImpact : Math.max(quotedImpact, feltImpact)
  // Selling what you hold is always your call; buying something nothing vouches for is not.
  const block = tradeMode === 'buy' ? buyBlock(sheet, quotedImpact) : null

  if (!isMainnet) {
    return (
      <Card>
        <Text className="text-sm" style={{ color: BRAND.graphite }}>
          Tailing swaps on Solana mainnet. Switch the network to Mainnet in Me, Network.
        </Text>
      </Card>
    )
  }

  const heldTokens = decimals != null ? formatAmount(Number(held) / 10 ** decimals) : null
  const title = side === 'buy' ? 'Tail this move' : mode === 'buy' ? `Buy ${symbol}` : 'Tail this sell'
  const actionLabel = tail.isPending
    ? inFlight
      ? 'Waiting for your wallet…'
      : 'Checking your balance…'
    : mode === 'checking'
      ? 'Checking what you hold…'
      : mode === 'unknown'
        ? "Couldn't read your balance"
        : block === 'honeypot'
          ? 'Flagged as a honeypot'
          : block === 'unvetted'
            ? 'Too risky to tail'
            : block === 'impact'
              ? `Price impact ${quotedImpact!.toFixed(1)}% is too high`
              : mode === 'sell'
                ? share === 100
                  ? `Sell all your ${symbol}`
                  : `Sell ${share}% of your ${symbol}`
                : side === 'sell'
                  ? `Buy ${formatUsd(usd)}`
                  : `Tail ${formatUsd(usd)}`

  const confirmAndGo = (shown: JupiterQuote) => {
    // What the sheet flagged is what the user is asked about, all at once, before the wallet opens.
    const flags = mode === 'buy' ? safetyFlags(sheet) : []
    if (quotedImpact != null && quotedImpact > CONFIRM_IMPACT_PCT)
      flags.push({
        body: 'The pool is thin for this amount, so the price you get is noticeably worse than the chart. Try a smaller amount, or go ahead.',
        title: `This moves the price ${quotedImpact.toFixed(1)}%`,
      })
    else if (feltImpact != null && feltImpact > CONFIRM_IMPACT_PCT)
      flags.push({
        body: "Jupiter's route reports little price impact, but at CoinGecko's price these tokens are worth noticeably less than you pay. Prices can lag on new tokens, so check the chart.",
        title: `About ${feltImpact.toFixed(0)}% above the market price`,
      })
    if (!flags.length) return tail.mutate(shown)
    confirmAction({
      cancel: 'Don’t tail it',
      confirm: mode === 'sell' ? 'Sell anyway' : 'Go ahead anyway',
      danger: true,
      safeFirst: true,
      flags,
      onConfirm: () => tail.mutate(shown),
      title: flags.length === 1 ? 'One flag on this token' : `${flags.length} flags on this token`,
    })
  }

  return (
    <View className="gap-3">
      <SectionTitle>{title}</SectionTitle>
      <Card className="gap-4">
        {side === 'sell' ? (
          <Text accessibilityLiveRegion="polite" className="text-sm leading-5" style={{ color: BRAND.graphite }}>
            {mode === 'checking'
              ? `They sold. Checking how much ${symbol} you hold…`
              : mode === 'unknown'
                ? `They sold. Tailgate couldn't read your ${symbol} balance, so it can't offer to sell yours yet.`
                : mode === 'sell'
                  ? `They sold. You hold ${heldTokens ?? 'some'} ${symbol}: sell some of it the same way.`
                  : `They sold. You don't hold any ${symbol}, so there's nothing of yours to sell. You can still buy it.`}
          </Text>
        ) : null}
        {mode === 'unknown' ? (
          <ActionButton
            label="Try again"
            loading={holding.isFetching}
            onPress={() => void holding.refetch()}
            size="sm"
            variant="secondary"
          />
        ) : null}
        {block === 'honeypot' ? (
          <Text className="text-sm font-semibold leading-5" style={{ color: BRAND.down }}>
            CoinGecko flags this token as a honeypot: buyers may not be able to sell it. Tailgate won&apos;t tail it.
          </Text>
        ) : block === 'unvetted' ? (
          <Text className="text-sm font-semibold leading-5" style={{ color: BRAND.down }}>
            {`No honeypot reading and under $${groupDigits(UNVETTED_POOL_USD)} of liquidity: nothing vouches for this token, so Tailgate won't tail it.`}
          </Text>
        ) : null}
        {block === 'honeypot' || block === 'unvetted' || !tradeMode ? null : (
          <>
            <View className="gap-2">
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                {mode === 'sell' ? 'How much of yours' : 'Amount'}
              </Text>
              {mode === 'sell' ? (
                <Segmented
                  onChange={(v) => setShare(Number(v))}
                  options={SHARES.map((p) => ({
                    label: p === 100 ? 'All' : `${p}%`,
                    spoken: p === 100 ? `Sell all your ${symbol}` : `Sell ${p} percent of your ${symbol}`,
                    value: String(p),
                  }))}
                  value={String(share)}
                />
              ) : (
                <Segmented
                  onChange={(v) => setUsd(Number(v))}
                  options={AMOUNTS.map((a) => ({ label: `$${a}`, spoken: `Pay ${a} dollars`, value: String(a) }))}
                  value={String(usd)}
                />
              )}
            </View>
            <View className="gap-2">
              <Text className="text-xs" style={{ color: BRAND.graphite }}>
                {mode === 'sell' ? 'Get back' : 'Pay with'}
              </Text>
              <Segmented
                onChange={setCoin}
                options={[
                  {
                    label: 'USDC',
                    spoken: mode === 'sell' ? 'Get back USDC' : 'Pay with USDC',
                    value: 'USDC' as const,
                  },
                  { label: 'SOL', spoken: mode === 'sell' ? 'Get back SOL' : 'Pay with SOL', value: 'SOL' as const },
                ]}
                value={coin}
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
                      {outAmount}
                    </Text>
                    {' via '}
                    {[...new Set(quote.data.routePlan.map((r) => r.swapInfo.label))].join(' and ')}
                  </Text>
                  <Text
                    className="text-sm"
                    style={{ color: impact != null && impact > 2 ? BRAND.warn : BRAND.graphite }}
                  >
                    {impactLine(quotedImpact, feltImpact, slippage)}
                  </Text>
                </>
              ) : null}
            </View>
          </>
        )}

        {inFlight && !done ? (
          <View className="gap-2">
            <Text accessibilityLiveRegion="polite" className="font-semibold" style={{ color: BRAND.ink }}>
              {!inFlight.signature
                ? tail.isPending
                  ? 'Finish in your wallet.'
                  : 'Checking whether your last tail went out. This takes up to a minute and a half…'
                : settleError
                  ? 'Your tail was sent but is not confirmed yet. Check it on Solscan before trying again.'
                  : 'Your tail is on its way. Confirming on Solana…'}
            </Text>
            {inFlight.signature ? (
              <ActionButton
                icon="open-outline"
                label="View on Solscan"
                onPress={() => void Linking.openURL(`https://solscan.io/tx/${inFlight.signature}`)}
                size="sm"
                variant="secondary"
              />
            ) : null}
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
            <Text accessibilityLiveRegion="polite" className="font-semibold" style={{ color: BRAND.up }}>
              {resultWord(done.mode ?? locked, side)} It will show in your crew&apos;s feed in a minute or two.
            </Text>
            <ActionButton
              icon="open-outline"
              label="View on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${done.signature}`)}
              size="sm"
              variant="secondary"
            />
          </View>
        ) : (
          <ActionButton
            disabled={!quote.data || !!block || !tradeMode}
            label={actionLabel}
            loading={tail.isPending}
            onPress={() => quote.data && confirmAndGo(quote.data)}
            size="lg"
          />
        )}
        {shownError ? (
          <Text
            accessibilityLiveRegion="assertive"
            className="text-sm"
            style={{
              color:
                shownError instanceof TxUnknownError
                  ? BRAND.warn
                  : shownError instanceof TxNotSentError
                    ? BRAND.graphite
                    : BRAND.down,
            }}
          >
            {formatError(shownError)}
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

/** The result line's first word, from what the swap did rather than what the panel shows now. */
function resultWord(did: 'buy' | 'sell' | null | undefined, side: 'buy' | 'sell') {
  if (did === 'sell') return 'Sold.'
  if (did === 'buy' && side === 'sell') return 'Bought.'
  return 'Tailed.'
}

/** Jupiter's own impact figure, plus the market-price estimate only when it says something more. */
function impactLine(quoted: number | null, felt: number | null, slippageBps: number) {
  const base = `Price impact ${quoted != null ? `${quoted.toFixed(2)}%` : '—'}, max slippage ${slippageBps / 100}%`
  return felt != null && felt > (quoted ?? 0) + 2 ? `${base}. About ${felt.toFixed(0)}% above CoinGecko's price.` : base
}
