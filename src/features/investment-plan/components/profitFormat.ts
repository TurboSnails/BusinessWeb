export const pct = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`
export const usd = (v: number, digits = 0): string =>
  `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
export const tone = (v: number | null | undefined): string | undefined => (v === null || v === undefined || Math.abs(v) < 1e-9 ? undefined : v > 0 ? 'is-up' : 'is-down')
/** 重点块和仓位列表里的盈亏颜色（refine.css） */
export const rfTone = (v: number | null | undefined): string => (tone(v) ?? '').replace('is-', 'rf-')
