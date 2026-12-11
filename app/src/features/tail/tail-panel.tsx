import { getBase58Decoder, getBase64Encoder, getTransactionDecoder } from '@solana/kit'
import Ionicons from '@/features/ui/ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import * as Linking from 'expo-linking'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Text, View } from 'react-native'

import { apiFetch } from '@/features/api/api-client'
import type { TokenSheet } from '@/features/api/api-types'
import { useAppCluster, useSolanaClient } from '@/features/cluster/data-access/cluster-provider'
import { useCrews } from '@/features/crews/use-crews'
import { useRequiredSession } from '@/features/session/session-provider'
import { reportTailResult } from '@/features/tail/report-tail'
import { askForExitAlerts } from '@/features/push/exit-watch'
import { markExitDone } from '@/features/tail/exits-done'
import { type MyTails, useMyTails } from '@/features/tail/tail-report'
import { assertCanPay, assertCanSell, tokenBalance } from '@/features/tail/can-pay'
import { buildSwap, getQuote, type JupiterQuote, SOL_MINT, toInputAmount, USDC_MINT } from '@/features/tail/jupiter'
import { BRAND } from '@/features/ui/brand'
import { confirmAction } from '@/features/ui/confirm-sheet'
import { ActionButton, Card, Display, Segmented, SectionTitle } from '@/features/ui/components'
import { displaySymbol, formatAmount, formatUsd, groupDigits, shortAddress } from '@/features/ui/format'
import {
  claimTail,
  clearPendingTail,
  getPendingTail,
  releaseTailClaim,
  savePendingTail,
} from '@/features/tail/pending-tail'
import {
  isQuoteStale,
  type PendingTail,
  quoteWorsened,
  signingTail,
  slippageBps,
  confirmTitle,
  estimatedImpactPct,
  EXIT_SHARE_PCT,
  impactLine,
  routeLine,
  resultWord,
  tailMode,
  walletSentNothing,
} from '@/features/tail/tail-rules'
import { buyBlock, CONFIRM_IMPACT_PCT, safetyFlags, UNVETTED_POOL_USD } from '@/features/token/safety'
import { settleTail } from '@/features/tail/settle-tail'
import { TxNotSentError, TxPendingError, TxUnknownError } from '@/features/wallet/util/confirm-signature'
import { formatError } from '@/features/wallet/util/format-error'

const AMOUNTS = [5, 10, 25, 50]
const SHARES = [25, 50, 100]
/** The quote the user saw, with when it was fetched, so its age is judged honestly. */
interface ShownQuote {
  quote: JupiterQuote
  at: number
}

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
  note,
  guide = false,
}: {
  sheet: TokenSheet
  side?: 'buy' | 'sell'
  /** Opened from the first-run guide's "Show me one": the panel says which step this is. */
  guide?: boolean
  /** The crewmate's trade being followed, so the feed can show who tailed it. */
  tradeId?: string
  /** Why a move opened from the feed is a plain trade here rather than a tail. */
  note?: string
}) {
  const { token, athlete } = useRequiredSession()
  // A tail in flight belongs to one wallet and one token: signing in as someone else on this phone
  // neither inherits nor clears it.
  const pendingKey = `${athlete.wallet}:${sheet.address}`
  // Following a crewmate's trade is a tail; opened from Pulse or the sheet alone, it's a plain buy.
  const verb = tradeId ? 'tail' : 'buy'
  const wallet = useMobileWallet()
  const { cluster } = useAppCluster()
  const client = useSolanaClient()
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
  const router = useRouter()
  const crews = useCrews()
  const hasCrew = (crews.data ?? []).some((c) => !c.isDemo && c.joined)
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
  const [inFlight, setInFlight] = useState<PendingTail | null>(() => getPendingTail(pendingKey))
  // True only while the wallet app is actually open, so "Finish in your wallet" is never shown
  // after it has closed and the app is waiting out an unclear answer.
  const [walletOpen, setWalletOpen] = useState(false)

  const tail = useMutation({
    // Signs the quote on screen. A stale one is refreshed first, and if the new one gives
    // noticeably less, the user sees it before anything is signed.
    mutationFn: async ({ quote: shown, at }: ShownQuote) => {
      // The claim was taken in `start`, before this ran; it is let go once the tail is saved or abandoned.
      try {
        return await sendTail(shown, at)
      } finally {
        releaseTailClaim(pendingKey)
      }
    },
    // Unlocked again on a failure, so the panel follows the balance once more; a swap still going
    // through keeps the lock until it settles.
    onError: (err) => {
      if (!(err instanceof TxPendingError)) setLocked(null)
    },
    onMutate: () => setLocked(tradeMode),
    onSuccess: ({ signature, tradeId: followed, mode: done, share: sold }) => landed(signature, followed, done, sold),
  })

  /**
   * Starts a tail, once. The claim is checked and taken synchronously, before `mutate`, so a double
   * tap (or a second panel) is a silent no-op: it never replaces the first tail's state on screen.
   */
  function start(shown: ShownQuote) {
    if (tail.isPending || !claimTail(pendingKey)) return
    tail.mutate(shown)
  }

  /** Checks, quotes, signs and settles one tail. Only ever run under the claim taken in `start`. */
  async function sendTail(shown: JupiterQuote, shownAt: number) {
    const account = wallet.account ?? (await wallet.connect())
    const me = account.address.toString()
    // The crew credits the signed-in athlete, so the swap must come from that same wallet.
    if (me !== athlete.wallet)
      throw new Error(
        `Your wallet is on a different account (${shortAddress(me)}) than the one you signed in with. Switch to ${shortAddress(athlete.wallet)} in your wallet and tap again.`,
      )
    if (tradeMode === 'buy') await assertCanPay(client, me, coin, BigInt(shown.inAmount))
    else await assertCanSell(client, me, sheet.address, BigInt(shown.inAmount))
    let q = shown
    // Aged from when this quote was fetched, not the query's latest refetch: the confirm sheet may
    // have stayed open while a newer one arrived behind it.
    if (isQuoteStale(shownAt, MAX_QUOTE_AGE_MS)) {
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
      ...(tradeMode === 'sell' ? { share } : {}),
      // Only a move in the trade's own direction counts as tailing it: buying after their sell doesn't.
      tradeId: tradeMode === side ? tradeId : undefined,
    })
    savePendingTail(pendingKey, signing)
    setInFlight(signing)
    let signature: string
    setWalletOpen(true)
    try {
      signature = getBase58Decoder().decode(await wallet.signAndSendTransaction(tx, slot))
    } catch (err) {
      setWalletOpen(false)
      if (walletSentNothing(err)) {
        clearPendingTail(pendingKey)
        setInFlight(null)
        throw err
      }
      // Not a clear "no": it may have been sent. Wait out the blockhash before allowing another.
      return settle(signing)
    }
    setWalletOpen(false)
    const sent: PendingTail = { ...signing, signature }
    savePendingTail(pendingKey, sent)
    setInFlight(sent)
    return settle(sent)
  }

  const resume = useMutation({
    mutationFn: (sent: PendingTail) => settle(sent),
    onError: (err) => {
      if (!(err instanceof TxPendingError)) setLocked(null)
    },
    // The record carries the trade it follows, so a tail confirmed later is still reported.
    onSuccess: ({ signature, tradeId: followed, mode: done, share: sold }) => landed(signature, followed, done, sold),
  })

  /** Whether the landed swap counts as a tail: only then is it scored on Me. */
  const [counted, setCounted] = useState<'checking' | 'yes' | 'no' | null>(null)
  /** Why the server didn't count it, in its words, when it said. */
  const [refusal, setRefusal] = useState<string | null>(null)
  /** A tail confirmed: refresh what you hold, and let the crew see you followed the move. */
  function landed(signature: string, followed: string | undefined, done?: string, sold?: number) {
    void queryClient.invalidateQueries({ queryKey: ['holding', sheet.address] })
    // You got out (half or more of what you held, as the server counts it): any "they sold, you
    // still hold" about this token is over, before the next sync says so. A trim leaves it open.
    const out = done === 'sell' && (sold == null || sold >= EXIT_SHARE_PCT)
    if (out) markExitDone(athlete.wallet, sheet.address)
    if (out)
      queryClient.setQueriesData<MyTails>({ queryKey: ['my-tails'] }, (old) =>
        old
          ? { ...old, items: old.items.map((i) => (i.token.address === sheet.address ? { ...i, youSold: true } : i)) }
          : old,
      )
    // A buy you copied is one you'll want to hear about when they sell: ask now, when it makes sense.
    if (done !== 'sell')
      void askForExitAlerts().then(() => queryClient.invalidateQueries({ queryKey: ['exit-alerts'] }))
    if (followed && signature) {
      setCounted('checking')
      // Best effort: the swap stands whether or not it counts as a tail.
      reportTailResult(token, followed, signature, undefined, undefined, sold)
        .then(({ ok, reason }) => {
          // Resolves not ok (never throws) when the server refused or couldn't be reached.
          setCounted(ok ? 'yes' : 'no')
          setRefusal(ok ? null : (reason ?? null))
          if (ok)
            return Promise.all([
              queryClient.invalidateQueries({ queryKey: ['feed'] }),
              queryClient.invalidateQueries({ queryKey: ['my-tails'] }),
            ])
        })
        .catch(() => setCounted('no'))
    }
  }
  useEffect(() => {
    if (inFlight && !tail.isPending && resume.isIdle) resume.mutate(inFlight)
    // Only on mount: a swap sent from this screen is already being settled by `tail`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Waits for a sent swap to land or provably drop. Only then may the user tail again. */
  function settle(sent: PendingTail) {
    return settleTail(client, sheet.address, sent, () => {
      clearPendingTail(pendingKey)
      setInFlight(null)
    })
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
        {tradeId && side === 'buy' ? <PracticeTail guide={guide} tradeId={tradeId} /> : null}
      </Card>
    )
  }

  const heldTokens = decimals != null ? formatAmount(Number(held) / 10 ** decimals) : null
  // Without a crewmate's trade (a trending token, say) it's a plain buy, and says so.
  const title = !tradeId
    ? mode === 'sell'
      ? `Sell ${symbol}`
      : `Buy ${symbol}`
    : side === 'buy'
      ? 'Tail this move'
      : mode === 'buy'
        ? `Buy ${symbol}`
        : 'Tail this sell'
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
            ? `Too risky to ${verb}`
            : block === 'impact'
              ? `Price impact ${quotedImpact!.toFixed(1)}% is too high`
              : mode === 'sell'
                ? share === 100
                  ? `Sell all your ${symbol}`
                  : `Sell ${share}% of your ${symbol}`
                : side === 'sell' || !tradeId
                  ? `Buy ${formatUsd(usd)}`
                  : `Tail ${formatUsd(usd)}`

  const confirmAndGo = (shown: ShownQuote) => {
    // What the sheet flagged is what the user is asked about, all at once, before the wallet opens.
    const flags = mode === 'buy' ? safetyFlags(sheet) : []
    const tokenFlags = flags.length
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
    if (!flags.length) return start(shown)
    confirmAction({
      cancel: `Don’t ${verb} it`,
      confirm: mode === 'sell' ? 'Sell anyway' : 'Go ahead anyway',
      danger: true,
      safeFirst: true,
      flags,
      onConfirm: () => start(shown),
      title: confirmTitle(tokenFlags, flags.length - tokenFlags),
    })
  }

  return (
    <View className="gap-3">
      <SectionTitle>{title}</SectionTitle>
      {guide && tradeId && !done && !note ? (
        <View
          accessibilityLabel="Step 1 of 3. Check the quote, then tail it and sign in your wallet."
          accessible
          className="flex-row items-center gap-2 rounded-xl px-3 py-2"
          style={{ backgroundColor: BRAND.accentSoft }}
        >
          <View
            className="items-center justify-center"
            style={{ backgroundColor: BRAND.accent, borderRadius: 11, height: 22, width: 22 }}
          >
            <Text className="text-xs font-bold" style={{ color: BRAND.onAccent }}>
              1
            </Text>
          </View>
          <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.ink }}>
            Check the quote, then tail it and sign in your wallet.
          </Text>
        </View>
      ) : null}
      {note ? (
        <View className="flex-row gap-2 rounded-xl px-3 py-2" style={{ backgroundColor: BRAND.warnSoft }}>
          <Ionicons color={BRAND.warn} name="information-circle-outline" size={18} />
          <Text className="flex-1 text-sm leading-5" style={{ color: BRAND.ink }}>
            {note}
          </Text>
        </View>
      ) : null}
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
            CoinGecko flags this token as a honeypot: buyers may not be able to sell it. {`Tailgate won't ${verb} it.`}
          </Text>
        ) : block === 'unvetted' ? (
          <Text className="text-sm font-semibold leading-5" style={{ color: BRAND.down }}>
            {`No honeypot reading and under $${groupDigits(UNVETTED_POOL_USD)} of liquidity: nothing vouches for this token, so Tailgate won't ${verb} it.`}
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
                  {/* A receipt: what you get, big; how, in one quiet line; amber only when it costs you. */}
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    You get about
                  </Text>
                  <Display numberOfLines={1} size={30} weight="black">
                    {outAmount}
                  </Display>
                  <Text className="text-xs" style={{ color: BRAND.graphite }}>
                    {routeLine(quote.data.routePlan.map((r) => r.swapInfo.label))}
                  </Text>
                  <Text
                    className="text-xs"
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
                ? walletOpen
                  ? 'Finish in your wallet.'
                  : `Checking whether your last ${verb} went out. This takes up to a minute and a half…`
                : settleError
                  ? `Your ${verb} was sent but is not confirmed yet. Check it on Solscan before trying again.`
                  : `Your ${verb} is on its way. Confirming on Solana…`}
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
            {!tail.isPending && !resume.isPending ? (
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
              {resultWord(done.mode ?? locked, side, !!done.tradeId)}{' '}
              {/* What was actually followed (a buy after their sell isn't), and whether it counted. */}
              {done.tradeId && counted !== 'no'
                ? 'Tailgate scores it on Me, under Did tailing pay?, against their own move.'
                : done.tradeId
                  ? `It's in your wallet. Not counted as a tail${refusal ? `: ${refusal.charAt(0).toLowerCase()}${refusal.slice(1)}` : '.'}`
                  : hasCrew
                    ? "It will show in your crew's feed in a minute or two."
                    : 'Start a crew and your friends see moves like this one.'}
            </Text>
            {done.tradeId && counted !== 'no' ? (
              <ActionButton
                icon="stats-chart-outline"
                label={guide ? 'Next: see if it paid' : 'See how it does'}
                onPress={() => router.navigate('/me')}
                size="sm"
              />
            ) : null}
            <ActionButton
              icon="open-outline"
              label="View on Solscan"
              onPress={() => void Linking.openURL(`https://solscan.io/tx/${done.signature}`)}
              size="sm"
              variant="secondary"
            />
          </View>
        ) : (
          <>
            <ActionButton
              disabled={!quote.data || !!block || !tradeMode}
              label={actionLabel}
              loading={tail.isPending}
              onPress={() => quote.data && confirmAndGo({ at: quote.dataUpdatedAt, quote: quote.data })}
              size="lg"
            />
            {tradeId && side === 'buy' && mode === 'buy' ? <PracticeTail guide={guide} tradeId={tradeId} /> : null}
          </>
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
          {`You review and sign every ${verb} in your wallet. Tailgate never trades for you.`}
        </Text>
      </Card>
    </View>
  )
}

/**
 * Copy the buy without money: no swap, no wallet. Scored on Me apart from real tails, from the
 * price when you practised (as a real copy would buy), so anyone can see what tailing them does.
 */
function PracticeTail({ tradeId, guide }: { tradeId: string; guide: boolean }) {
  const { token } = useRequiredSession()
  const queryClient = useQueryClient()
  const router = useRouter()
  const practice = useMutation({
    mutationFn: () => apiFetch('/tails/practice', { body: { tradeId }, token }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['my-tails'] })
      // So the phone can say when the trader sells and your practice copy closes. Not awaited:
      // the saved message shows behind Android's prompt.
      void askForExitAlerts()
        .catch(() => null)
        .then(() => queryClient.invalidateQueries({ queryKey: ['exit-alerts'] }))
    },
  })
  // Practising the same buy twice changes nothing on Me, so a second visit says where it is instead.
  const already = !!useMyTails().data?.practice?.items.some((t) => t.tradeId === tradeId)
  if (practice.isSuccess || already)
    return (
      <View className="gap-2">
        <Text accessibilityLiveRegion="polite" className="text-sm" style={{ color: BRAND.ink }}>
          {practice.isSuccess
            ? 'Practice tail saved. No money moved: Tailgate scores it on Me as if you had bought just now.'
            : 'You practised this one. Tailgate scores it on Me from the price when you practised.'}
        </Text>
        <ActionButton
          icon="stats-chart-outline"
          label={guide ? 'Next: see if it paid' : 'See how it does'}
          onPress={() => router.navigate('/me')}
          size="sm"
        />
      </View>
    )
  return (
    <View className="gap-1">
      <ActionButton
        icon="flask-outline"
        label="Practise instead, no money"
        loading={practice.isPending}
        onPress={() => practice.mutate()}
        size="sm"
        variant="secondary"
      />
      {practice.error ? (
        <Text className="text-sm" style={{ color: BRAND.down }}>
          {formatError(practice.error)}
        </Text>
      ) : null}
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
