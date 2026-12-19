// 指标注册表：参数默认值与夹取、实例计数与上限、副图纵轴与参考线（design 第 4.1 节）。
// 上限按「指标实例」计：主图叠加 ≤ 3 个、副图 ≤ 3 个；SMA / EMA 是均线组，一个实例含 1～6 个周期，整组算 1 个。

import { atr, boll, ema, hasNoVolume, kdj, macd, obv, rsi, sma, vwap } from './core'
import type {
  ComputeContext, IndicatorDef, IndicatorInstance, IndicatorKey, IndicatorLine, IndicatorParams, KBar, Placement, Series,
} from './types'

export const MAX_OVERLAY = 3
export const MAX_PANE = 3
export const MAX_MA_PERIODS = 6

/** 均线颜色：沿用工作台原有的 5/10/20/60/120/250 配色，其他周期按位置取色 */
const MA_COLOR: Record<number, string> = {
  5: '--system-teal', 10: '--system-yellow', 20: '--accent', 60: '--system-purple', 120: '--warm-ink', 250: '--text-secondary',
}
const MA_FALLBACK = ['--system-teal', '--system-yellow', '--accent', '--system-purple', '--warm-ink', '--text-secondary']
export const maColorToken = (period: number, index: number): string => MA_COLOR[period] ?? MA_FALLBACK[index % MA_FALLBACK.length]

const closesOf = (bars: readonly KBar[]): number[] => bars.map(b => b.c)
const num = (p: IndicatorParams, k: string): number => p[k] as number
const periodsOf = (p: IndicatorParams): number[] => (Array.isArray(p.periods) ? p.periods : [])

function maGroup(key: 'sma' | 'ema'): IndicatorDef {
  const isSma = key === 'sma'
  return {
    key,
    urlKey: isSma ? 'ma' : 'ema',
    label: isSma ? '均线（SMA）' : '指数均线（EMA）',
    short: isSma ? 'MA' : 'EMA',
    placement: 'overlay',
    paramOrder: ['periods'],
    defaults: { periods: isSma ? [5, 10, 20, 60] : [12, 26] },
    limits: { periods: [2, 250] },
    integer: ['periods'],
    compute(bars, params) {
      const cs = closesOf(bars)
      const out: Record<string, Series> = {}
      for (const p of periodsOf(params)) out[`${isSma ? 'ma' : 'ema'}${p}`] = isSma ? sma(cs, p) : ema(cs, p)
      return out
    },
    scale: { mode: 'auto' },
    guides: [],
    lines: [],
    note: isSma
      ? '简单移动平均：收盘价 n 根平均，前 n−1 根没有值。'
      : '指数移动平均：第 n 根用前 n 根简单平均作初值，之后按 2/(n+1) 平滑（本站工作台口径）。',
  }
}

const DEFS: Record<IndicatorKey, IndicatorDef> = {
  sma: maGroup('sma'),
  ema: maGroup('ema'),
  boll: {
    key: 'boll', urlKey: 'boll', label: '布林带', short: 'BOLL', placement: 'overlay',
    paramOrder: ['n', 'k'], defaults: { n: 20, k: 2 }, limits: { n: [2, 120], k: [0.5, 5] }, integer: ['n'],
    compute(bars, p) { const b = boll(closesOf(bars), num(p, 'n'), num(p, 'k')); return { mid: b.mid, upper: b.upper, lower: b.lower } },
    scale: { mode: 'auto' }, guides: [],
    lines: [
      { id: 'upper', label: '上轨', colorToken: '--system-purple' },
      { id: 'mid', label: '中轨', colorToken: '--warm-ink' },
      { id: 'lower', label: '下轨', colorToken: '--system-purple' },
    ],
    note: '中轨为 n 根收盘均价，上下轨 = 中轨 ± k 倍样本标准差（除以 n−1，与同花顺、技术选股一致）；TradingView 默认用总体标准差，带宽略窄。',
  },
  vwap: {
    key: 'vwap', urlKey: 'vwap', label: '成交量加权均价', short: 'VWAP', placement: 'overlay',
    paramOrder: [], defaults: {}, limits: {}, integer: [], intradayOnly: true, needsVolume: true,
    compute(bars, _p, ctx) { return { vwap: vwap(bars, ctx?.dayKey) } },
    scale: { mode: 'auto' }, guides: [],
    lines: [{ id: 'vwap', label: 'VWAP', colorToken: '--system-teal' }],
    note: '只用于分钟周期：按交易所当地日期每天重置，典型价 (高+低+收)/3 按成交量加权；无量的 K 线不计入。',
  },
  vol: {
    key: 'vol', urlKey: 'vol', label: '成交量', short: 'VOL', placement: 'pane',
    paramOrder: [], defaults: {}, limits: {}, integer: [], needsVolume: true,
    compute(bars) { return { vol: bars.map(b => b.v) } },
    scale: { mode: 'auto' }, guides: [],
    lines: [{ id: 'vol', label: '量', colorToken: '--text-secondary', style: 'histogram' }],
    note: '原始成交量柱，颜色随当根涨跌。',
  },
  macd: {
    key: 'macd', urlKey: 'macd', label: 'MACD', short: 'MACD', placement: 'pane',
    paramOrder: ['fast', 'slow', 'signal'], defaults: { fast: 12, slow: 26, signal: 9 },
    limits: { fast: [2, 60], slow: [3, 120], signal: [2, 60] }, integer: ['fast', 'slow', 'signal'],
    compute(bars, p) {
      const m = macd(closesOf(bars), num(p, 'fast'), num(p, 'slow'), num(p, 'signal'))
      return { hist: m.map(x => x.hist), dif: m.map(x => x.dif), dea: m.map(x => x.dea) }
    },
    scale: { mode: 'auto' }, guides: [0],
    lines: [
      { id: 'hist', label: '柱', colorToken: '--text-secondary', style: 'histogram' },
      { id: 'dif', label: 'DIF', colorToken: '--accent' },
      { id: 'dea', label: 'DEA', colorToken: '--system-yellow' },
    ],
    note: 'DIF = 快 EMA − 慢 EMA，DEA = DIF 的 EMA；柱 = DIF − DEA，不乘 2，柱高约为同花顺、通达信的一半。',
  },
  rsi: {
    key: 'rsi', urlKey: 'rsi', label: '相对强弱', short: 'RSI', placement: 'pane',
    paramOrder: ['n'], defaults: { n: 14 }, limits: { n: [2, 100] }, integer: ['n'],
    compute(bars, p) { return { rsi: rsi(closesOf(bars), num(p, 'n')) } },
    scale: { mode: 'fixed', min: 0, max: 100 }, guides: [30, 70],
    lines: [{ id: 'rsi', label: 'RSI', colorToken: '--accent' }],
    note: 'Wilder 平滑（与同花顺、技术选股一致），从第 2 根起就有值；完全或近似横盘时没有值。',
  },
  kdj: {
    key: 'kdj', urlKey: 'kdj', label: '随机指标', short: 'KDJ', placement: 'pane',
    paramOrder: ['n', 'm1', 'm2'], defaults: { n: 9, m1: 3, m2: 3 },
    limits: { n: [2, 100], m1: [1, 30], m2: [1, 30] }, integer: ['n', 'm1', 'm2'],
    compute(bars, p) {
      const r = kdj(bars.map(b => b.h), bars.map(b => b.l), closesOf(bars), num(p, 'n'), num(p, 'm1'), num(p, 'm2'))
      return { k: r.k, d: r.d, j: r.j }
    },
    scale: { mode: 'fixed', min: 0, max: 100 }, guides: [20, 80],
    lines: [
      { id: 'k', label: 'K', colorToken: '--accent' },
      { id: 'd', label: 'D', colorToken: '--system-yellow' },
      { id: 'j', label: 'J', colorToken: '--system-purple' },
    ],
    note: 'K、D 初值 50；n 日最高与最低几乎相同（差 ≤ 1e−9）时 RSV 沿用上一值（与技术选股一致）；J 可超出 0～100。',
  },
  atr: {
    key: 'atr', urlKey: 'atr', label: '平均真实波幅', short: 'ATR', placement: 'pane',
    paramOrder: ['n'], defaults: { n: 14 }, limits: { n: [1, 100] }, integer: ['n'],
    compute(bars, p) { return { atr: atr(bars, num(p, 'n')) } },
    scale: { mode: 'auto' }, guides: [],
    lines: [{ id: 'atr', label: 'ATR', colorToken: '--warm-ink' }],
    note: '真实波幅取 高−低、|高−昨收|、|低−昨收| 的最大值；首个值为前 n 根简单平均，之后 Wilder 平滑。',
  },
  obv: {
    key: 'obv', urlKey: 'obv', label: '能量潮', short: 'OBV', placement: 'pane',
    paramOrder: [], defaults: {}, limits: {}, integer: [], needsVolume: true,
    compute(bars) { return { obv: obv(bars) } },
    scale: { mode: 'auto' }, guides: [],
    lines: [{ id: 'obv', label: 'OBV', colorToken: '--system-teal' }],
    note: '从 0 起累计：收涨加当根成交量，收跌减去，平盘不变。',
  },
}

/** 面板里的展示顺序 */
export const INDICATOR_KEYS: readonly IndicatorKey[] = ['sma', 'ema', 'boll', 'vwap', 'vol', 'macd', 'rsi', 'kdj', 'atr', 'obv']

export function getIndicatorDef(key: IndicatorKey): IndicatorDef {
  return DEFS[key]
}

export function isIndicatorKey(v: unknown): v is IndicatorKey {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(DEFS, v)
}

/** 网址写法 → key（`ma` → sma） */
export function keyFromUrlKey(urlKey: string): IndicatorKey | null {
  const k = urlKey.trim().toLowerCase()
  for (const key of INDICATOR_KEYS) if (DEFS[key].urlKey === k) return key
  return null
}

export function placementOf(key: IndicatorKey): Placement {
  return DEFS[key].placement
}

export interface ClampResult { params: IndicatorParams; adjusted: string[] }

function clampNumber(def: IndicatorDef, name: string, raw: unknown, notes: string[]): number {
  const [lo, hi] = def.limits[name]
  const fallback = def.defaults[name] as number
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    if (raw !== undefined) notes.push(`${def.short} 参数 ${name} 无效，已用默认值 ${fallback}`)
    return fallback
  }
  let v = def.integer.includes(name) ? Math.round(raw) : raw
  if (v < lo) v = lo
  if (v > hi) v = hi
  if (v !== raw) notes.push(`${def.short} 参数 ${name} ${raw} 超出范围 ${lo}～${hi}，已调整为 ${v}`)
  return v
}

/** 参数夹取：越界夹到边界并记下说明；均线组周期去重排序、最多 6 个，空列表退回默认 */
export function clampParams(key: IndicatorKey, raw: Partial<IndicatorParams> | undefined): ClampResult {
  const def = DEFS[key]
  const notes: string[] = []
  const params: IndicatorParams = {}
  for (const name of def.paramOrder) {
    const value = raw?.[name]
    const fallback = def.defaults[name]
    if (Array.isArray(fallback)) {
      const [lo, hi] = def.limits[name]
      const list = Array.isArray(value) ? value : value === undefined ? [...fallback] : [value]
      const clamped: number[] = []
      for (const x of list) {
        if (typeof x !== 'number' || !Number.isFinite(x)) { notes.push(`${def.short} 周期 ${String(x)} 无效，已忽略`); continue }
        const v = Math.min(hi, Math.max(lo, Math.round(x)))
        if (v !== x) notes.push(`${def.short} 周期 ${x} 超出范围 ${lo}～${hi}，已调整为 ${v}`)
        clamped.push(v)
      }
      let periods = [...new Set(clamped)].sort((a, b) => a - b)
      if (periods.length > MAX_MA_PERIODS) {
        notes.push(`${def.short} 最多 ${MAX_MA_PERIODS} 个周期，多出的已去掉`)
        periods = periods.slice(0, MAX_MA_PERIODS)
      }
      if (!periods.length) {
        if (Array.isArray(value)) notes.push(`${def.short} 没有有效周期，已用默认值`)
        periods = [...fallback]
      }
      params[name] = periods
    } else {
      params[name] = clampNumber(def, name, value, notes)
    }
  }
  if (key === 'macd') {
    const [, slowHi] = def.limits.slow
    let fast = params.fast as number, slow = params.slow as number
    if (fast >= slow) {
      slow = Math.min(slowHi, fast + 1)
      if (fast >= slow) fast = slow - 1
      notes.push(`MACD 快线周期须小于慢线，已调整为 ${fast},${slow}`)
      params.fast = fast
      params.slow = slow
    }
  }
  return { params, adjusted: notes }
}

export function defaultInstance(key: IndicatorKey): IndicatorInstance {
  return { key, params: clampParams(key, undefined).params }
}

export interface PlacementCount { overlay: number; pane: number }

/** 实例计数：均线组整组算 1 个 */
export function countInstances(list: readonly IndicatorInstance[]): PlacementCount {
  const c: PlacementCount = { overlay: 0, pane: 0 }
  for (const i of list) c[DEFS[i.key].placement] += 1
  return c
}

/** 能否再加这个指标：同一键只能有 1 个实例；所在位置未满 */
export function canAddInstance(list: readonly IndicatorInstance[], key: IndicatorKey): { ok: boolean; reason?: string } {
  if (list.some(i => i.key === key)) return { ok: false, reason: '已添加' }
  const placement = DEFS[key].placement
  const c = countInstances(list)
  if (placement === 'overlay' && c.overlay >= MAX_OVERLAY) return { ok: false, reason: `主图最多 ${MAX_OVERLAY} 个指标` }
  if (placement === 'pane' && c.pane >= MAX_PANE) return { ok: false, reason: `副图最多 ${MAX_PANE} 个` }
  return { ok: true }
}

export interface NormalizeResult { instances: IndicatorInstance[]; notes: string[] }

/**
 * 实例列表规范化：丢弃未知键；参数夹取；同一键出现两次时后一个覆盖前一个（排在后一个的位置）；
 * 主图、副图各按列表顺序保留前 3 个。
 */
export function normalizeInstances(raw: readonly unknown[]): NormalizeResult {
  const notes: string[] = []
  const staged: IndicatorInstance[] = []
  for (const item of raw) {
    const o = item && typeof item === 'object' ? item as { key?: unknown; params?: unknown } : null
    if (!o || !isIndicatorKey(o.key)) {
      notes.push(`未知指标 ${o && typeof o.key === 'string' ? o.key : String(item)} 已忽略`)
      continue
    }
    const { params, adjusted } = clampParams(o.key, (o.params && typeof o.params === 'object' ? o.params : undefined) as IndicatorParams | undefined)
    notes.push(...adjusted)
    const prevIdx = staged.findIndex(x => x.key === o.key)
    if (prevIdx >= 0) staged.splice(prevIdx, 1)
    staged.push({ key: o.key, params })
  }
  const out: IndicatorInstance[] = []
  const c: PlacementCount = { overlay: 0, pane: 0 }
  for (const inst of staged) {
    const pl = DEFS[inst.key].placement
    const max = pl === 'overlay' ? MAX_OVERLAY : MAX_PANE
    if (c[pl] >= max) { notes.push(`${DEFS[inst.key].short} 超出${pl === 'overlay' ? '主图' : '副图'}上限 ${max} 个，已去掉`); continue }
    c[pl] += 1
    out.push(inst)
  }
  return { instances: out, notes }
}

/** 实例的线：均线组每个周期一条 */
export function linesOf(inst: IndicatorInstance): IndicatorLine[] {
  const def = DEFS[inst.key]
  if (inst.key === 'sma' || inst.key === 'ema') {
    const prefix = inst.key === 'sma' ? 'ma' : 'ema'
    return periodsOf(inst.params).map((p, i) => ({ id: `${prefix}${p}`, label: `${def.short}${p}`, colorToken: maColorToken(p, i) }))
  }
  return def.lines
}

export function computeInstance(inst: IndicatorInstance, bars: readonly KBar[], ctx?: ComputeContext): Record<string, Series> {
  return DEFS[inst.key].compute(bars, inst.params, ctx)
}

/** 简短描述：MA 5,10,20,60 / BOLL(20,2) / OBV */
export function describeInstance(inst: IndicatorInstance): string {
  const def = DEFS[inst.key]
  if (inst.key === 'sma' || inst.key === 'ema') return `${def.short} ${periodsOf(inst.params).join(',')}`
  if (!def.paramOrder.length) return def.short
  return `${def.short}(${def.paramOrder.map(n => inst.params[n]).join(',')})`
}

/** 这个实例在当前数据与周期下能否画；不能时给出提示 */
export function availability(
  inst: IndicatorInstance,
  bars: readonly KBar[],
  opts: { intraday: boolean },
): { ok: true } | { ok: false; reason: string } {
  const def = DEFS[inst.key]
  if (def.intradayOnly && !opts.intraday) return { ok: false, reason: `${def.short} 只用于分钟周期` }
  if (def.needsVolume && hasNoVolume(bars)) return { ok: false, reason: '该标的无成交量数据' }
  return { ok: true }
}
