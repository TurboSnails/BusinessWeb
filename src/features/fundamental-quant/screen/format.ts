import type { DisplayUnit, FactorKey, FactorMeta, PresetMeta } from '../types'
import { FLAG } from '../types'
export { VERDICT_LABEL, VERDICT_LEGEND } from '../verdict'

export const SIZE_TIER_LABEL: Record<0 | 1 | 2, string> = {
  0: '最小 30%',
  1: '中间 40%',
  2: '最大 30%',
}

export function hasFlag(flags: number, bit: number): boolean {
  return (flags & bit) !== 0
}

export function flagLabels(flags: number): string[] {
  const out: string[] = []
  if (hasFlag(flags, FLAG.ST)) out.push('ST')
  if (hasFlag(flags, FLAG.FINANCIAL)) out.push('金融业')
  if (hasFlag(flags, FLAG.NEW_LISTING)) out.push('次新')
  if (hasFlag(flags, FLAG.SUSPENDED)) out.push('停牌')
  if (hasFlag(flags, FLAG.LOSS)) out.push('亏损')
  if (hasFlag(flags, FLAG.NEG_EQUITY)) out.push('负权益')
  if (hasFlag(flags, FLAG.STALE_REPORT)) out.push('报告陈旧')
  if (hasFlag(flags, FLAG.OUT_OF_UNIVERSE)) out.push('池外')
  if (hasFlag(flags, FLAG.ILLIQUID)) out.push('流动性不足')
  if (hasFlag(flags, FLAG.SIZE_CUT)) out.push('最小 30%')
  return out
}

export function formatRaw(value: number | null | undefined, unit: DisplayUnit): string {
  if (value == null || Number.isNaN(value)) return '—'
  if (unit === 'x') return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  if (unit === 'sd') return `${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}σ`
  return `${value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })}%`
}

/**
 * PE：归母亏损看 FLAG.LOSS。
 * 扣非 PE：不以 FLAG.LOSS 为准；display 空且行业/全市场百分位有值 →「亏损」。
 */
export function formatPeDisplay(
  value: number | null | undefined,
  flags: number,
  factorKey: FactorKey,
  pct?: number | null,
): string {
  if (factorKey === 'cn_ep_ttm') {
    if (hasFlag(flags, FLAG.LOSS)) return '亏损'
    if (value == null || Number.isNaN(value)) return '—'
    return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  }
  if (factorKey === 'cn_ep_ded_ttm') {
    const empty = value == null || Number.isNaN(value)
    if (empty && pct != null && !Number.isNaN(pct)) return '亏损'
    if (empty) return '—'
    return value!.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
  }
  if (value == null || Number.isNaN(value)) return '—'
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

export function formatScore(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

export function formatPctRank(pct: number | null | undefined, scope: 0 | 1 | undefined): string {
  if (pct == null || Number.isNaN(pct)) return '—'
  const text = `前 ${Math.max(1, Math.round(100 - pct))}%`
  return scope === 1 ? `${text}·全市场` : text
}

export function formatMcapYi(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 0 })
}

export function presetShort(preset: Pick<PresetMeta, 'short' | 'label'> | undefined): string {
  if (!preset) return '—'
  const short = preset.short?.trim()
  return short || preset.label
}

export function presetComponentsText(preset: PresetMeta): string {
  return preset.components
    .map(c => (c.sign < 0 ? `−${c.label}` : c.label))
    .join('、')
}

export function factorByKey(factors: FactorMeta[], key: FactorKey): FactorMeta | undefined {
  return factors.find(f => f.key === key)
}
