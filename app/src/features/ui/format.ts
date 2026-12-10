export function shortAddress(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`
}

export function formatUsd(v: number | null | undefined, opts: { signed?: boolean } = {}) {
  if (v == null || !Number.isFinite(v)) return '—'
  const sign = opts.signed ? (v > 0 ? '+' : v < 0 ? '−' : '') : v < 0 ? '−' : ''
  const a = Math.abs(v)
  const body =
    a >= 1_000_000
      ? `${(a / 1_000_000).toFixed(2)}M`
      : a >= 10_000
        ? `${(a / 1000).toFixed(1)}k`
        : a >= 100
          ? a.toFixed(0)
          : a.toFixed(2)
  return `${sign}$${body}`
}

/** Token prices span many orders of magnitude: keep 4 significant digits. */
export function formatPrice(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return '—'
  if (v >= 1) return `$${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  return `$${v.toPrecision(4)}`
}

export function formatPct(v: number | null | undefined, digits = 1) {
  if (v == null || !Number.isFinite(v)) return '—'
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`
}

export function formatAmount(v: number | null | undefined) {
  if (v == null) return ''
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`
  if (v >= 1000) return `${(v / 1000).toFixed(1)}k`
  return v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 4 : 2 })
}

export function timeAgo(ts: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/** A percentage as a screen reader should say it: "up 12.5 percent". */
export function spokenPct(v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return 'no change data'
  return `${v >= 0 ? 'up' : 'down'} ${Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1)} percent`
}
