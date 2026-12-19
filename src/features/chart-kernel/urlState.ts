// 图表网址参数（design 第 4.2 节）：ind（指标与参数）、cmp（叠加比较）、log（对数坐标）、range（可见区间预设）。
// s（标的）与 tf（周期）沿用宿主页面与工作台原有的读写。

import { clampParams, getIndicatorDef, keyFromUrlKey, normalizeInstances } from './indicators/registry'
import type { IndicatorInstance, IndicatorKey, IndicatorParams } from './indicators/types'

export const MAX_COMPARE = 3

/**
 * 解析 `ind`：`~` 分隔，每段 `键[:参数,参数]`；均线组 `ma:5,10,20,60` 是一个实例。
 * 未知键丢弃；越界参数夹到边界；同一键出现两次时后一个覆盖前一个；主图、副图各保留前 3 个。notes 给页面提示用。
 */
export function parseInd(raw: string): { instances: IndicatorInstance[]; notes: string[] } {
  const notes: string[] = []
  const staged: { key: IndicatorKey; params?: IndicatorParams }[] = []
  for (const seg of raw.split('~')) {
    const part = seg.trim()
    if (!part) continue
    const [head, rest] = part.split(':', 2)
    const key = keyFromUrlKey(head)
    if (!key) { notes.push(`未知指标 ${head} 已忽略`); continue }
    const def = getIndicatorDef(key)
    if (rest == null || rest.trim() === '') { staged.push({ key }); continue }
    const nums = rest.split(',').map(s => s.trim()).filter(Boolean).map(Number)
    const params: IndicatorParams = {}
    if (key === 'sma' || key === 'ema') params.periods = nums
    else def.paramOrder.forEach((name, i) => { if (i < nums.length) params[name] = nums[i] })
    staged.push({ key, params })
  }
  // 夹取说明只在这里收一次（normalizeInstances 内部还会再夹取，已合法的参数不会再产生说明）
  const clamped = staged.map(s => {
    const r = clampParams(s.key, s.params)
    notes.push(...r.adjusted)
    return { key: s.key, params: r.params }
  })
  const norm = normalizeInstances(clamped)
  notes.push(...norm.notes)
  return { instances: norm.instances, notes }
}

const sameParams = (a: IndicatorParams, b: IndicatorParams): boolean => JSON.stringify(a) === JSON.stringify(b)

/** 写成 `ind`：均线组总是带周期；其余参数等于默认值时只写键 */
export function serializeInd(list: readonly IndicatorInstance[]): string {
  return list.map(inst => {
    const def = getIndicatorDef(inst.key)
    if (inst.key === 'sma' || inst.key === 'ema') {
      const periods = Array.isArray(inst.params.periods) ? inst.params.periods : []
      return `${def.urlKey}:${periods.join(',')}`
    }
    if (!def.paramOrder.length || sameParams(inst.params, def.defaults)) return def.urlKey
    return `${def.urlKey}:${def.paramOrder.map(n => inst.params[n]).join(',')}`
  }).join('~')
}

/** `cmp`：逗号分隔，去重，最多 3 个；主标的自身不算 */
export function parseCmp(raw: string | null, main?: string): string[] {
  if (!raw) return []
  const out: string[] = []
  for (const s of raw.split(',')) {
    const sym = s.trim()
    if (!sym || out.includes(sym)) continue
    if (main && sym.toLowerCase() === main.toLowerCase()) continue
    out.push(sym)
    if (out.length >= MAX_COMPARE) break
  }
  return out
}

export const RANGE_PRESETS = ['3m', '6m', '1y', '3y', '5y', 'max'] as const
export type RangePreset = (typeof RANGE_PRESETS)[number]

export const RANGE_LABEL: Record<RangePreset, string> = {
  '3m': '3月', '6m': '6月', '1y': '1年', '3y': '3年', '5y': '5年', max: '全部',
}

export function isRangePreset(v: string | null | undefined): v is RangePreset {
  return !!v && (RANGE_PRESETS as readonly string[]).includes(v)
}

const RANGE_DAYS: Record<Exclude<RangePreset, 'max'>, number> = { '3m': 92, '6m': 183, '1y': 366, '3y': 1096, '5y': 1827 }

/**
 * 区间预设 → 第一根可见 K 线下标（只在已加载的 K 线里找；已加载的不够长时从第 0 根开始）。
 * times 为升序秒级时间。
 */
export function rangeStartIndex(times: readonly number[], preset: RangePreset): number {
  if (!times.length || preset === 'max') return 0
  const from = times[times.length - 1] - RANGE_DAYS[preset] * 86400
  let lo = 0, hi = times.length - 1, ans = times.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] >= from) { ans = mid; hi = mid - 1 } else lo = mid + 1
  }
  return ans
}
