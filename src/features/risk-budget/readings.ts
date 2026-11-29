// 观察盘「风险预算」读数：只描述，不进入任何仓位或选股规则（openspec cycle-agnostic-portfolio 第 2 阶段）。
// 本文件只放纯函数；数据来源与日期见 docs/research/portfolio-modules-2026-11-29/PHASE2-INVENTORY.md。
import type { MacroSnapshot } from '../macro/indicators'
import { planReviewStatus } from '../investment-plan/schedule'
import { instantLocalDay } from '../investment-plan/selectors'
import { yuanToFen } from '../investment-plan/money'
import type { Day, PlanDocument } from '../investment-plan/types'

const DAY_MS = 86_400_000

/** 观测日距 today 的天数；日期无效时为 null */
export function ageDays(date: string, today: Date): number | null {
  const t = new Date(`${date.slice(0, 10)}T00:00:00Z`).getTime()
  if (Number.isNaN(t)) return null
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  return Math.floor((base - t) / DAY_MS)
}

/** 每个读数的过期标记：文字沿用宏观数据体检的「过期」与市场雷达的「滞后 N 天」 */
export type Freshness = { stale: boolean; label: string | null }

export function freshnessOf(date: string | null | undefined, maxAge: number, today: Date): Freshness {
  if (!date) return { stale: true, label: '缺日期' }
  const age = ageDays(date, today)
  if (age === null) return { stale: true, label: '日期无效' }
  return age > maxAge ? { stale: true, label: `过期 · 滞后 ${age} 天` } : { stale: false, label: null }
}

// ── 1. 标普再跌 30% 时美股资金约亏多少 ───────────────────────────────

export const DROP = 0.3

export type LossReading =
  | { kind: 'ok'; cap: number; share: number; exposure: number; loss: number; shareLabel: string }
  | { kind: 'na'; reason: string }

/**
 * 亏损 ≈ 上限 × 当前档位比例 × 30%（占美股资金的比例）。
 * share 取综合策略标题同一口径（resolveExecutable 的 holdShare），cap 取同一本地上限。
 */
export function lossReading(cap: number, share: number | null, shareLabel: string | null): LossReading {
  if (share == null || !Number.isFinite(share) || !Number.isFinite(cap)) {
    return { kind: 'na', reason: '当前档位比例暂时读不到，暂不换算。' }
  }
  const exposure = (cap / 100) * share
  return { kind: 'ok', cap, share, exposure, loss: exposure * DROP, shareLabel: shareLabel ?? '当前档位' }
}

// ── 2. 可用现金（本机「我的计划与持仓」，只读，不上传） ───────────────────

export type CashReading =
  | { kind: 'ok'; months: number; targetMonths: number | null; asOf: string | null; freshness: Freshness }
  | { kind: 'empty'; reason: string }

/** 备用金实际余额 ÷ 每月必要开支 = 可撑几个月；不输出金额 */
export function cashReading(doc: PlanDocument | null, today: Day): CashReading {
  if (!doc) return { kind: 'empty', reason: '本机还没有「我的计划与持仓」记录。' }
  const reserve = doc.funding.reserveActual
  const reserveFen = reserve.value ? yuanToFen(reserve.value.amount) : null
  const expenseFen = doc.funding.monthlyNecessaryExpense ? yuanToFen(doc.funding.monthlyNecessaryExpense.amount) : null
  if (reserveFen === null) return { kind: 'empty', reason: '计划里还没填备用金实际余额。' }
  if (expenseFen === null || expenseFen <= 0n) return { kind: 'empty', reason: '计划里还没填每月必要开支，算不出能撑几个月。' }
  const months = Number((reserveFen * 10n) / expenseFen) / 10
  let freshness: Freshness = { stale: false, label: null }
  if (reserve.source === 'legacy' || !reserve.asOf || !reserve.verifiedAt) {
    freshness = { stale: true, label: '缺核对日期' }
  } else if (doc.review) {
    // 与计划页「检查日之后还没重新核对金额」同一规则
    const st = planReviewStatus(doc.review, today)
    if (st.due && instantLocalDay(reserve.verifiedAt) < st.due) freshness = { stale: true, label: '过期 · 检查日后未核对' }
  }
  return { kind: 'ok', months, targetMonths: doc.funding.emergencyMonths, asOf: reserve.asOf, freshness }
}

// ── 3. 三个风险偏好比值（只展示） ─────────────────────────────────────

export type PriceSlice = { id: string; symbol?: string; name: string; history: [string, number][] }
export type SlicesFile = { generatedAt?: string; slices: PriceSlice[] }

export type RatioDef = { id: string; label: string; num: string; den: string; evidence: string }

/** 代码对应 public/data/cn-market-slices.json 的 slice id（小写） */
export const RATIOS: RatioDef[] = [
  { id: 'semi-lowvol', label: '半导体 ÷ 红利低波', num: 'h30184', den: 'h30269', evidence: 'L-032' },
  { id: 'cyb-lowvol', label: '创业板 ÷ 红利低波', num: '399006', den: 'h30269', evidence: 'L-005' },
  { id: 'hs300-div', label: '沪深300 ÷ 中证红利', num: '000300', den: '000922', evidence: 'L-056' },
]

/** A 股日线：比照宏观体检里中国日频读数的 10 天上限（含长假） */
export const RATIO_MAX_AGE = 10
const LONG_WINDOW = 200
const SHORT_WINDOW = 20
/** 200 个交易日约 290 个日历日；超过 400 天说明尾部不是日线（文件前段是周线） */
const DAILY_SPAN_LIMIT = 400

export type RatioReading =
  | { kind: 'ok'; def: RatioDef; date: string; value: number; ma20: number; ma200: number; freshness: Freshness }
  | { kind: 'na'; def: RatioDef; reason: string }

const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length

export function ratioReading(def: RatioDef, file: SlicesFile | null, today: Date): RatioReading {
  if (!file || !Array.isArray(file.slices)) return { kind: 'na', def, reason: 'A 股指数日线文件没取到。' }
  const num = file.slices.find(s => s.id === def.num)
  const den = file.slices.find(s => s.id === def.den)
  const missing = [num ? null : def.num, den ? null : def.den].filter(Boolean)
  if (missing.length) return { kind: 'na', def, reason: `本站没有 ${missing.join('、').toUpperCase()} 的价格序列。` }
  const denBy = new Map(den!.history)
  const aligned = num!.history.flatMap(([d, v]) => {
    const w = denBy.get(d)
    return w && w > 0 && v > 0 ? [[d, v / w] as [string, number]] : []
  })
  if (aligned.length < LONG_WINDOW) return { kind: 'na', def, reason: `两边同日的收盘不足 ${LONG_WINDOW} 个交易日。` }
  const tail = aligned.slice(-LONG_WINDOW)
  const span = ageDays(tail[0][0], new Date(`${tail.at(-1)![0]}T00:00:00Z`))
  if (span === null || span > DAILY_SPAN_LIMIT) return { kind: 'na', def, reason: `近 ${LONG_WINDOW} 个点不是连续日线，算不了 200 日均值。` }
  const values = tail.map(([, v]) => v)
  const date = tail.at(-1)![0]
  return {
    kind: 'ok',
    def,
    date,
    value: values.at(-1)!,
    ma20: mean(values.slice(-SHORT_WINDOW)),
    ma200: mean(values),
    freshness: freshnessOf(date, RATIO_MAX_AGE, today),
  }
}

// ── 4. 信用利差与 VIX（宏观快照，背景读数） ─────────────────────────────

export type MacroKey = 'hy' | 'vix'
export type MacroReading =
  | { kind: 'ok'; key: MacroKey; label: string; value: number; unit: string; digits: number; date: string; freshness: Freshness }
  | { kind: 'na'; key: MacroKey; label: string; reason: string }

/** 与 src/features/macro/quality.ts 的 US 规则一致：hy、vix 都是 7 天 */
const MACRO_DEFS: Record<MacroKey, { label: string; unit: string; digits: number; maxAge: number }> = {
  hy: { label: '高收益债利差', unit: '个基点', digits: 0, maxAge: 7 },
  vix: { label: 'VIX', unit: '点', digits: 1, maxAge: 7 },
}

export function macroReading(key: MacroKey, snap: MacroSnapshot | null, today: Date): MacroReading {
  const def = MACRO_DEFS[key]
  const latest = snap?.series?.[key]?.latest
  if (!latest || !Number.isFinite(latest.value)) return { kind: 'na', key, label: def.label, reason: snap ? '这次没拉到。' : '宏观快照还没取到。' }
  return {
    kind: 'ok',
    key,
    label: def.label,
    value: latest.value,
    unit: def.unit,
    digits: def.digits,
    date: latest.date,
    freshness: freshnessOf(latest.date, def.maxAge, today),
  }
}
