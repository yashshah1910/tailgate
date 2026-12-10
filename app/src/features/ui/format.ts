export function shortAddress(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`
}

/**
 * Digits grouped in threes with commas, without relying on Intl (Hermes builds may ship without
 * locale data, where toLocaleString leaves "12345" ungrouped).
 */
export function groupDigits(v: number, maxFraction = 0) {
  const [int, frac] = Math.abs(v).toFixed(maxFraction).split('.')
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const trimmed = frac?.replace(/0+$/, '')
  return `${v < 0 ? '-' : ''}${grouped}${trimmed ? `.${trimmed}` : ''}`
}

/** One decimal at most, and none when it is zero: 3.0 → "3", 48.14 → "48.1". */
function oneDecimal(v: number) {
  return v.toFixed(1).replace(/\.0$/, '')
}

/**
 * Dollars, one rule everywhere: cents under $100, whole dollars under $1,000, then thousands
 * ("$8.9k") and millions ("$1.25M"), so figures sitting side by side read alike.
 */
export function formatUsd(v: number | null | undefined, opts: { signed?: boolean } = {}) {
  if (v == null || !Number.isFinite(v)) return '—'
  const sign = opts.signed ? (v > 0 ? '+' : v < 0 ? '−' : '') : v < 0 ? '−' : ''
  const a = Math.abs(v)
  const body =
    a >= 999_950
      ? `${(a / 1_000_000).toFixed(2)}M`
      : a >= 999.5
        ? `${oneDecimal(a / 1000)}k`
        : a >= 100
          ? a.toFixed(0)
          : a.toFixed(2).replace(/\.00$/, '')
  return `${sign}$${body}`
}

/** Token prices span many orders of magnitude: keep 4 significant digits. */
export function formatPrice(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return '—'
  // Cents always shown, as a price is written: "$133.80", never "$133.8".
  if (v >= 1) {
    const [whole, cents] = v.toFixed(2).split('.')
    return `$${groupDigits(Number(whole), 0)}.${cents}`
  }
  if (v <= 0) return '$0'
  // Four significant digits written out in full: memecoins under a millionth of a dollar would
  // otherwise come out in exponent form ("1.200e-7").
  const decimals = Math.min(20, Math.ceil(-Math.log10(v)) + 3)
  const text = v.toFixed(decimals)
  // Rounded up to a dollar ("1.0000"): write it as one.
  if (Number(text) >= 1) return '$1.00'
  // Trailing zeros go, but never below cents: "$0.50", not "$0.5".
  const frac = text.split('.')[1] ?? ''
  return `$0.${frac.replace(/0+$/, '').padEnd(2, '0')}`
}

export function formatPct(v: number | null | undefined, digits = 1) {
  if (v == null || !Number.isFinite(v)) return '—'
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`
}

export function formatAmount(v: number | null | undefined) {
  if (v == null) return ''
  if (v >= 999_950) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 999.95) return `${oneDecimal(v / 1000)}k`
  return groupDigits(v, v < 1 ? 4 : 2)
}

export function timeAgo(ts: number, now = Date.now()) {
  // Non-breaking spaces, so "15 min ago" never wraps mid-phrase.
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 60) return 'just\u00A0now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}\u00A0min\u00A0ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}\u00A0h\u00A0ago`
  return `${Math.round(h / 24)}\u00A0d\u00A0ago`
}

/** A percentage as a screen reader should say it: "up 12.5 percent". */
export function spokenPct(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return 'no change data'
  if (Math.abs(v) < FLAT_PCT) return 'no change'
  return `${v >= 0 ? 'up' : 'down'} ${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)} percent`
}

/**
 * A ticker as people write it: all-lowercase symbols ("coc") are shown in capitals like every
 * other ticker, while deliberate mixed case ("jitoSOL") is kept.
 */
export function displaySymbol(symbol: string | null | undefined) {
  if (!symbol) return null
  return symbol === symbol.toLowerCase() ? symbol.toUpperCase() : symbol
}

/** Under this, a move rounds to 0.0% and is shown as flat: neither a gain nor a loss. */
export const FLAT_PCT = 0.05

/**
 * The words under a trade's move, so its colour reads right. After a buy, up is good. After a
 * sell, the price falling means they got out in time and rising means they sold too soon.
 */
export function moveCaption(side: 'buy' | 'sell', changePct: number | null) {
  if (side === 'buy') return 'since they\nbought'
  if (changePct == null || Math.abs(changePct) < FLAT_PCT) return 'since they\nsold'
  return changePct > 0 ? 'missed since\nthey sold' : 'dodged since\nthey sold'
}

/** "3 athletes", or "1 athlete, 2 scouts" when the crew follows public wallets too. */
export function rosterCount(athletes: number, scouts = 0) {
  const people = `${athletes} ${athletes === 1 ? 'athlete' : 'athletes'}`
  return scouts ? `${people}, ${scouts} ${scouts === 1 ? 'scout' : 'scouts'}` : people
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st… */
export function ordinal(n: number) {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
}

/**
 * A suggested trader's record, open positions included: "+$41.2k overall, 9 of 14 tokens sold at a
 * profit", or "+$41.2k overall across 79 tokens".
 */
export function trackRecordLine(r: {
  realizedUsd: number
  unrealizedUsd?: number
  tokens: number
  wins: number | null
  closed: number | null
}) {
  const profit = `${formatUsd(r.realizedUsd + (r.unrealizedUsd ?? 0), { signed: true })} overall`
  return r.wins != null && r.closed != null
    ? `${profit}, ${r.wins} of ${r.closed} ${r.closed === 1 ? 'token' : 'tokens'} sold at a profit`
    : `${profit} across ${r.tokens} tokens`
}
