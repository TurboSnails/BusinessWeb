/**
 * QQQ 回撤风险提醒（站内辅助观察，2026-12-16）。
 *
 * 只读 public/data/portfolio-prices/QQQ.json 的 dates / close（拆股调整后收盘，不用 adjClose）。
 * 取最后一个已收盘的美股交易日：抓取时刻（纽约时间）早于 16:00 时，抓取当日那一条是盘中价，剔除。
 * 200 日简单均线为主，250 日为参照。收盘低于 200 日线 → 提醒趋势偏弱；否则只说「未触发」，不说安全。
 *
 * 不参与综合仓位、评分或执行。日线观察 ≠ 回测里的月末信号。
 */
import { useCallback, useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'

export const QQQ_PRICES_FILE = 'portfolio-prices/QQQ.json'
export const MAIN_WINDOW = 200
export const REF_WINDOW = 250
/** 已收盘数据距今超过这么多自然日（按纽约日期）就不给当前结论 */
export const STALE_DAYS = 5
/** 纽约收盘时刻（分钟） */
const NY_CLOSE_MINUTES = 16 * 60

/** 已审核研究结论（docs/research/qqq-spy-pe-2026-12-16/defense/summary.csv，full / common 区间 base 与 sma250 行） */
export const QQQ_DEFENSE_EVIDENCE = {
  period: '2000-04 至 2026-11',
  costPct: 0.1,
  hold: { cagr: 7.65, mddDaily: -81.7 },
  ma200: { cagr: 8.16, mddDaily: -39.03 },
  ma250: { cagr: 7.85, mddDaily: -31.75, mddMonthly: -25.64 },
  since2004: { start: '2004-12', ma200Cagr: 9.49, holdCagr: 14.58 },
} as const

export type QqqRiskReading = {
  /** 最后一个已收盘交易日 */
  date: string
  close: number
  ma200: number
  ma250: number
  /** close / ma − 1 */
  dev200: number
  dev250: number
  /** 近一年最高收盘与日期、当前相对它的回撤（≤ 0） */
  high: number
  highDate: string
  drawdown: number
  /** 收盘低于 200 日线 */
  triggered: boolean
  /** 是否剔除了抓取当日的盘中价 */
  droppedIntraday: boolean
}

export type QqqRiskResult =
  | { status: 'ready'; reading: QqqRiskReading }
  | { status: 'stale'; date: string; ageDays: number }
  | { status: 'invalid'; message: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const nyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** 某一时刻在纽约的日期与当日分钟数 */
export function nyClock(at: Date): { date: string; minutes: number } {
  const parts: Record<string, string> = {}
  for (const p of nyFormat.formatToParts(at)) parts[p.type] = p.value
  const hour = Number(parts.hour) % 24
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: hour * 60 + Number(parts.minute) }
}

/** 两个 YYYY-MM-DD 之间的自然日数（b − a） */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

function mean(values: number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length
}

function oneYearBefore(date: string): string {
  return `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`
}

/** 读数文件 → 读数。now 为当前时刻（测试注入）。 */
export function evaluateQqqRisk(raw: unknown, now: Date): QqqRiskResult {
  if (!raw || typeof raw !== 'object') return { status: 'invalid', message: '数据结构异常' }
  const file = raw as Record<string, unknown>
  if (file.symbol != null && file.symbol !== 'QQQ') return { status: 'invalid', message: `代码不是 QQQ：${String(file.symbol)}` }
  if (file.seriesStatus != null && file.seriesStatus !== 'ok') return { status: 'invalid', message: `价格序列状态异常：${String(file.seriesStatus)}` }
  const { dates, close } = file
  if (!Array.isArray(dates) || !Array.isArray(close) || dates.length !== close.length || dates.length === 0) {
    return { status: 'invalid', message: '数据结构异常，日期与收盘价对不上' }
  }
  for (let i = 0; i < dates.length; i++) {
    if (!isDate(dates[i])) return { status: 'invalid', message: `日期无效 ${String(dates[i])}` }
    if (i > 0 && (dates[i] as string) <= (dates[i - 1] as string)) return { status: 'invalid', message: `日期未按顺序 ${String(dates[i])}` }
    const c = close[i]
    if (typeof c !== 'number' || !Number.isFinite(c) || c <= 0) return { status: 'invalid', message: `收盘价无效 ${String(dates[i])}` }
  }
  const lastRaw = dates[dates.length - 1] as string
  if (file.asOf != null && file.asOf !== lastRaw) {
    return { status: 'invalid', message: '数据日期与 asOf 不一致' }
  }

  const fetchedRaw = typeof file.fetchedAt === 'string' ? file.fetchedAt : typeof file.generatedAt === 'string' ? file.generatedAt : null
  const fetched = fetchedRaw ? new Date(fetchedRaw) : null
  if (!fetched || Number.isNaN(fetched.getTime())) {
    return { status: 'invalid', message: '缺少抓取时间，无法判断最后一天是否已收盘' }
  }
  if (fetched.getTime() > now.getTime()) return { status: 'invalid', message: '抓取时间晚于当前时间' }
  const at = nyClock(fetched)
  if (lastRaw > at.date) return { status: 'invalid', message: '数据日期晚于抓取时间' }
  const droppedIntraday = lastRaw === at.date && at.minutes < NY_CLOSE_MINUTES
  const n = droppedIntraday ? dates.length - 1 : dates.length
  if (n < REF_WINDOW) return { status: 'invalid', message: `历史不足 ${REF_WINDOW} 个交易日` }

  const ds = dates.slice(0, n) as string[]
  const cs = close.slice(0, n) as number[]
  const date = ds[n - 1]
  const ageDays = dayDiff(date, nyClock(now).date)
  if (ageDays > STALE_DAYS) return { status: 'stale', date, ageDays }

  const last = cs[n - 1]
  const ma200 = mean(cs.slice(n - MAIN_WINDOW))
  const ma250 = mean(cs.slice(n - REF_WINDOW))
  const from = oneYearBefore(date)
  let high = last
  let highDate = date
  for (let i = n - 1; i >= 0 && ds[i] >= from; i--) {
    if (cs[i] > high) { high = cs[i]; highDate = ds[i] }
  }
  return {
    status: 'ready',
    reading: {
      date,
      close: last,
      ma200,
      ma250,
      dev200: last / ma200 - 1,
      dev250: last / ma250 - 1,
      high,
      highDate,
      drawdown: last / high - 1,
      triggered: last < ma200,
      droppedIntraday,
    },
  }
}

export type QqqRiskState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | QqqRiskResult

/** 独立加载，失败或过期时可 retry()；不依赖综合策略读数。 */
export function useQqqRisk(fetcher?: typeof fetch): QqqRiskState & { retry: () => void } {
  const [state, setState] = useState<QqqRiskState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt(n => n + 1)
  }, [])
  useEffect(() => {
    let alive = true
    loadDataJson<unknown>(QQQ_PRICES_FILE, { fetcher, fresh: attempt > 0, timeoutMs: 20_000 }).then(
      raw => { if (alive) setState(evaluateQqqRisk(raw, new Date())) },
      (error: unknown) => { if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { alive = false }
  }, [fetcher, attempt])
  return { ...state, retry }
}

/** +1.2% / −3.4% */
export function signedPct(v: number): string {
  const pct = (Math.abs(v) * 100).toFixed(1)
  if (pct === '0.0') return '0.0%'
  return `${v > 0 ? '+' : '−'}${pct}%`
}

export function price(v: number): string {
  return v.toFixed(2)
}
