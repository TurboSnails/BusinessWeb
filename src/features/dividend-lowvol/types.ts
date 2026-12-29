import { isCalendarDate } from '../../utils/datasetEnvelope'
import type { DatasetSchema } from '../../utils/dataJson'

/** 保守、中性、乐观 */
export type Triple = [number, number, number]
export type StockClass = 'bank' | 'cyclical' | 'infra' | 'general'
/** [日期, 收盘, 中性评分, 价值比低, 中, 高, PE, 股息率%, 利差%, 正常化 PE]；覆盖不足的周后面几项为 null */
export type WeekRow = [string, number, ...(number | null)[]]

export interface Constituent {
  code: string
  name: string
  board: string
  cls: StockClass
  weight: number
  mv: number
  pe: number | null
  pb: number | null
  dy: number | null
  ttm: number | null
  normProfit: number | null
  sustainRoe: number | null
  payout: number | null
  cashCover: number | null
  growth: number | null
  vp: Triple
  fairPb: number | null
  bank: { npl: number | null; coverage: number | null; cet1: number | null; nim: number | null } | null
  flags: string[]
}

export interface SectorRow { board: string; cls: StockClass; weight: number; vp: number; ttmPe: number | null; normPe: number | null }

export interface Lookthrough {
  asOf: string
  params: { erp: number; lambda: number[]; rf: number; [key: string]: unknown }
  current: {
    date: string
    close: number
    vp: Triple
    score: Triple
    fair: Triple
    impliedErp: [number | null, number | null, number | null]
    /** 按指数权重算，只和正常化 PE 比 */
    pe: number | null
    peNormalized: number | null
    /** 官方口径：市值合计 ÷ 利润合计，软件上看到的就是它 */
    peOfficial: number | null
    dy: number | null
    cgb10y: number | null
    spread: number | null
    rf: number
    g: number | null
    payout: number | null
    /** 历史上比现在更便宜的周占比，0–100，越高越贵 */
    pct: { pe: number | null; peOfficial: number | null; dy: number | null; spread: number | null; vp: number | null }
  }
  weekly: WeekRow[]
  sectors: SectorRow[]
  constituents: Constituent[]
  drift: {
    snapshots: { date: string; sectors: { board: string; weight: number }[]; fairPe: number | null }[]
    turnover: { date: string; weightReplaced: number; namesReplaced: number }[]
  }
  sensitivity: { erp: number[]; lambda: number[]; vp: number[][] }
  afterwards: { horizonWeeks: number; buckets: { label: string; weeks: number; medianTr: number | null; worstTr: number | null; bestTr: number | null }[] }
  checks: {
    /** 同口径对账 */
    peVsOfficial: { medianAbsPct: number | null; maxAbsPct: number | null }
    /** 停更的、没算进去的股票；正常为空 */
    stale: { code: string; name: string; date: string }[]
    dropped: { code: string; name: string; reason: string }[]
    weightSource?: { type: 'official' | 'report' | 'basket'; date: string }
  }
}

type Rec = Record<string, unknown>
const CLASSES: readonly string[] = ['bank', 'cyclical', 'infra', 'general']
const rec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const orNull = (v: unknown): number | null => (fin(v) ? v : null)
const triple = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every(fin)
const list = (v: unknown, ok: (item: Rec) => boolean): boolean => Array.isArray(v) && v.every(item => rec(item) && ok(item))
const text = (...values: unknown[]): boolean => values.every(v => typeof v === 'string')

/** 画页面离不开的部分；返回第一处不对的字段名 */
function problem(v: unknown): string | null {
  if (!rec(v)) return '顶层'
  const { params, current: c, weekly, drift, sensitivity: s, afterwards, checks } = v
  if (!rec(params) || !fin(params.erp)) return 'params'
  if (!rec(c) || !isCalendarDate(c.date) || !fin(c.close) || !fin(c.rf) || !triple(c.vp) || !triple(c.score) || !triple(c.fair) || !rec(c.pct)) return 'current'
  if (!Array.isArray(weekly) || !weekly.length || !weekly.every(w => Array.isArray(w) && isCalendarDate(w[0]) && fin(w[1]))) return 'weekly'
  if (!Array.isArray(v.constituents) || !v.constituents.length || !list(v.constituents, r => text(r.code, r.name, r.board) && CLASSES.includes(r.cls as string) && fin(r.weight) && triple(r.vp))) return 'constituents'
  if (!list(v.sectors, r => text(r.board) && fin(r.vp))) return 'sectors'
  if (!rec(drift) || !list(drift.snapshots, r => isCalendarDate(r.date) && list(r.sectors, x => text(x.board) && fin(x.weight)))
    || !list(drift.turnover, r => isCalendarDate(r.date) && fin(r.weightReplaced) && fin(r.namesReplaced))) return 'drift'
  if (!rec(s) || ![s.erp, s.lambda].every(x => Array.isArray(x) && x.every(fin)) || !Array.isArray(s.vp) || !s.vp.every(Array.isArray)) return 'sensitivity'
  if (!rec(afterwards) || !list(afterwards.buckets, r => text(r.label) && fin(r.weeks))) return 'afterwards'
  return rec(checks) ? null : 'checks'
}

const nulls = <K extends string>(from: Rec, keys: readonly K[]): Record<K, number | null> =>
  Object.fromEntries(keys.map(k => [k, orNull(from[k])])) as Record<K, number | null>

/** 核心数据不对就报错；次要读数缺了记 null，由页面写明缺数 */
export const lookthroughSchema: DatasetSchema<Lookthrough> = {
  safeParse(value) {
    const where = problem(value)
    if (where) return { success: false, error: { issues: [{ path: [where], message: '缺数据或类型不对' }] } }
    const v = value as Lookthrough
    const c = v.current as unknown as Rec
    const erps = Array.isArray(c.impliedErp) ? c.impliedErp : []
    const checks = v.checks as unknown as Rec
    const { weightSource: ws } = checks
    return {
      success: true,
      data: {
        ...v,
        current: {
          ...v.current,
          ...nulls(c, ['pe', 'peNormalized', 'peOfficial', 'dy', 'cgb10y', 'spread', 'g', 'payout']),
          impliedErp: [orNull(erps[0]), orNull(erps[1]), orNull(erps[2])],
          pct: nulls(c.pct as Rec, ['pe', 'peOfficial', 'dy', 'spread', 'vp']),
        },
        weekly: v.weekly.map((w): WeekRow => [w[0], w[1], ...Array.from({ length: 8 }, (_, i) => orNull(w[i + 2]))]),
        constituents: v.constituents.map(r => ({
          ...r,
          ...nulls(r as unknown as Rec, ['pe', 'pb', 'dy', 'ttm', 'normProfit', 'sustainRoe', 'payout', 'cashCover', 'growth', 'fairPb']),
          bank: rec(r.bank) ? nulls(r.bank, ['npl', 'coverage', 'cet1', 'nim']) : null,
          flags: Array.isArray(r.flags) ? r.flags.filter(f => typeof f === 'string') : [],
        })),
        checks: {
          peVsOfficial: nulls(rec(checks.peVsOfficial) ? checks.peVsOfficial : {}, ['medianAbsPct', 'maxAbsPct']),
          stale: list(checks.stale, r => text(r.code, r.name, r.date)) ? v.checks.stale : [],
          dropped: list(checks.dropped, r => text(r.code, r.name, r.reason)) ? v.checks.dropped : [],
          ...(rec(ws) && ['official', 'report', 'basket'].includes(ws.type as string) && isCalendarDate(ws.date) ? { weightSource: v.checks.weightSource } : {}),
        },
      },
    }
  },
}
