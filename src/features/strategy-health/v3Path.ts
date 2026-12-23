// V3 前推净值路径：只读 stress-signal.json 的 v3-20261218 冻结 half，对照 hold。
// 时点与成本对齐 scripts/lib/stress-policies.mjs simulatePath（收益用已成交仓位，收盘再换昨日目标，单边 10bp）。
// 禁止回测补写；真断档 / 样本不足 / 汇总不一致一律空路径。

import { previousTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import type { PathPoint, PathResult } from './paths'

const RULE = 'v3-20261218'
const SINCE = '2026-12-18'
/** 与 scripts/lib/stress-policies.mjs COST_BP 相同 */
const COST_BP = 10
const BENCHMARK = '持有 ACWI（hold）'
const NOTE =
  `自 ${SINCE} 起，按前推账本的 ACWI 收盘价比较触发后降至半仓与买入持有。` +
  '上一收盘的目标在下一收盘执行，单边成本 10bp（0.10%），现金无息。历史回测不计入此处。'

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const DAY_MS = 86_400_000
const EPS = 1e-12

type Obj = Record<string, unknown>

type V3Row = {
  date: string
  close: number
  gap: boolean
  weights: { half: number } | null
}

type PathSummary = { total: number; maxDD: number }

function dayNumber(date: string): number | null {
  const m = DATE_RE.exec(date)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const back = new Date(0)
  back.setUTCFullYear(y, mo - 1, d)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return Math.round(back.getTime() / DAY_MS)
}

function isDate(x: unknown): x is string {
  return typeof x === 'string' && dayNumber(x) !== null
}

function obj(x: unknown): Obj | null {
  return x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null
}

function num(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}

function fail(error: string): PathResult {
  return { points: [], benchmark: BENCHMARK, note: NOTE, error }
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPS
}

function readHalfWeight(weights: unknown): { half: number } | null | undefined {
  if (weights === null) return null
  const w = obj(weights)
  if (!w) return undefined
  const half = num(w.half)
  if (half !== 0.5 && half !== 1) return undefined
  return { half }
}

/** 账本前一行就是上一个交易日：标记是来源漏价造成的误报，收盘其实相连。冻结行不改，这里只核对日期。 */
function falseGap(prevDate: string | null, date: string): boolean {
  return prevDate !== null && previousTradingDay('us', date) === prevDate
}

function readRow(raw: unknown, prevDate: string | null, todayN: number): V3Row | string {
  const row = obj(raw)
  if (!row) return '行不是对象'
  const date = row.date
  if (!isDate(date)) return `日期非法：${String(date)}`
  const d = dayNumber(date)!
  if (d > todayN) return `含未来日期：${date}`
  if (date < SINCE) return `早于前推起点：${date}`
  if (prevDate !== null && dayNumber(date)! <= dayNumber(prevDate)!) {
    return `日期未严格升序：${prevDate} → ${date}`
  }
  const close = num(row.close)
  if (close == null || !(close > 0)) return `收盘非法：${date}`
  if (typeof row.gap !== 'boolean') return `缺 gap 标记：${date}`
  if (row.gap && !falseGap(prevDate, date)) return `收盘断档：${date}`
  const weights = readHalfWeight(row.weights)
  if (weights === undefined) return `half 仓位非法：${date}`
  return { date, close, gap: row.gap, weights }
}

/** 与 simulatePath(rows,'half') / simulatePath(rows,'hold',10,1) 同式，并吐出日净值点。 */
function simulateHalfVsHold(rows: V3Row[]): {
  points: PathPoint[]
  half: PathSummary
  hold: PathSummary
} {
  let halfNav = 1
  let holdNav = 1
  let halfHigh = 1
  let holdHigh = 1
  let halfDD = 0
  let holdDD = 0
  let halfWeight = 1
  const points: PathPoint[] = [{ date: rows[0].date, nav: 1, benchmark: 1 }]

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    const prev = rows[i - 1]
    const halfTarget = row.gap ? halfWeight : (prev.weights?.half ?? halfWeight)
    const halfTrade = Math.abs(halfTarget - halfWeight)
    const ret = row.close / prev.close - 1

    halfNav *= (1 + halfWeight * ret) * (1 - (halfTrade * COST_BP) / 10000)
    halfWeight = halfTarget
    halfHigh = Math.max(halfNav, halfHigh)
    halfDD = Math.min(halfDD, halfNav / halfHigh - 1)

    // hold：fixed=1，无调仓
    holdNav *= 1 + ret
    holdHigh = Math.max(holdNav, holdHigh)
    holdDD = Math.min(holdDD, holdNav / holdHigh - 1)

    points.push({ date: row.date, nav: halfNav, benchmark: holdNav })
  }

  return {
    points,
    half: { total: halfNav - 1, maxDD: halfDD },
    hold: { total: holdNav - 1, maxDD: holdDD },
  }
}

function readSummary(paths: Obj, id: string): PathSummary | string {
  const block = obj(paths[id])
  if (!block) return `缺 paths.${id}`
  const total = num(block.total)
  const maxDD = num(block.maxDD)
  if (total == null || maxDD == null) return `paths.${id} 缺 total/maxDD`
  return { total, maxDD }
}

/**
 * 从 stress-signal.json 全对象读出 V3 固定半仓前推净值路径。
 * today 为日历日 YYYY-MM-DD；不做交易决策，陈旧由外层处理。
 */
export function v3Path(raw: unknown, today: string): PathResult {
  if (!isDate(today)) return fail(`today 非法：${String(today)}`)
  const todayN = dayNumber(today)!
  const body = obj(raw)
  if (!body) return fail('data 不是对象')

  const book = obj(body.v3)
  if (!book) return fail('缺 v3 前推账本')
  if (book.rule !== RULE) return fail(`规则不符：期望 ${RULE}，实际 ${String(book.rule)}`)
  if (book.since !== SINCE) return fail(`前推起点错期：期望 ${SINCE}，实际 ${String(book.since)}`)
  if (!Array.isArray(book.rows)) return fail('v3.rows 不是数组')

  if (book.rows.length === 0) {
    return { ...fail('尚未开始，暂无前推收盘记录'), waiting: true }
  }

  const rows: V3Row[] = []
  for (const item of book.rows) {
    const parsed = readRow(item, rows.at(-1)?.date ?? null, todayN)
    if (typeof parsed === 'string') return fail(parsed)
    rows.push(parsed)
  }

  if (rows.length < 2) {
    return { ...fail('样本不足，无法核算路径'), waiting: true }
  }

  const sim = simulateHalfVsHold(rows)
  for (const p of sim.points) {
    if (!(p.nav > 0) || !(p.benchmark > 0)) return fail(`净值非正：${p.date}`)
  }

  if (book.paths == null) return fail('缺 paths 汇总，无法核对')
  const paths = obj(book.paths)
  if (!paths) return fail('paths 不是对象')

  const halfSum = readSummary(paths, 'half')
  if (typeof halfSum === 'string') return fail(halfSum)
  const holdSum = readSummary(paths, 'hold')
  if (typeof holdSum === 'string') return fail(holdSum)

  if (!near(sim.half.total, halfSum.total) || !near(sim.half.maxDD, halfSum.maxDD)) {
    return fail('half 路径与 paths.half 的 total/maxDD 不一致')
  }
  if (!near(sim.hold.total, holdSum.total) || !near(sim.hold.maxDD, holdSum.maxDD)) {
    return fail('hold 路径与 paths.hold 的 total/maxDD 不一致')
  }

  const mislabelled = rows.filter(r => r.gap).map(r => r.date)
  const note = mislabelled.length
    ? `${NOTE}${mislabelled.join('、')} 因行情来源漏了前一天收盘被误标断档，账本里两天收盘相连，按连续计算。` : NOTE
  return { points: sim.points, benchmark: BENCHMARK, note }
}
