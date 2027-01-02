// 影子记录「是否按时更新」的判断规则：监控面板（records.ts）与数据新鲜度巡检（scripts/data-freshness-check.mjs）共用这一份。
// 只依赖 freshness.ts（与巡检同一阈值、同一交易日历），不依赖 Vite / 浏览器，Node 可直接 import（用 .ts 扩展名）。
// 每个函数吃的是对应 JSON 文件解析后的对象，返回逐项检查；阈值、宽限期与面板原来的写法逐字相同。
import { addDays, latestReadySession, previousTradingDay } from '../../../../scripts/lib/trading-calendar.mjs'
import {
  FRESHNESS, frozenStatus, readingStatus, todayOf, type StatusResult,
} from './freshness.ts'

/** observed：这一项判断所用的观测日（读数日期，或冻结月；没有则为 null），给巡检报告用 */
export type Check = StatusResult & { label: string; observed?: string | null }

type Obj = Record<string, unknown>
export const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** 月度读数按「数据截至上月末」取观测日；当前读数的标签月份必须已开始。 */
export function observedForMonth(ym: string | null, now?: Date): string | null {
  if (!ym || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return null
  if (now && ym > todayOf(now).slice(0, 7)) return null
  return addDays(`${ym}-01`, -1)
}
export const lastMonthOf = (rows: unknown[], key = 'month'): string | null =>
  rows.map(r => str(obj(r)?.[key])).filter((m): m is string => !!m).sort().at(-1) ?? null

export type ShadowKey = 'vt3' | 'defensive' | 'sector' | 'style' | 'late' | 'etf'

/** 影子记录文件（相对仓库根目录 public/，与面板 SOURCES 同一批） */
export const SHADOW_FILES: Record<ShadowKey, string> = {
  vt3: 'data/vol-target-shadow.json',
  defensive: 'data/defensive-tilt-shadow.json',
  sector: 'data/sector-rotation-shadow.json',
  style: 'data/style-rotation-shadow.json',
  late: 'data/late-cycle-shadow.json',
  etf: 'data/etf-timing.json',
}

export const SHADOW_NAMES: Record<ShadowKey, string> = {
  vt3: '波动率目标 VT3 影子读数',
  defensive: '防守倾斜 ETF 影子运行',
  sector: '美股板块轮动 ETF 影子记录',
  style: '风格轮动 ETF 影子记录',
  late: '牛市后期预警影子读数',
  etf: 'A 股 ETF「择时 + 只认金叉」影子运行',
}

function etfEstimate(d: Obj | null, now: Date): Check {
  const current = obj(d?.current)
  const period = str(arr(current?.period)[1])
  const common = str(d?.latestCommonClose)
  const observed = common ?? period
  const base = { label: '当月预估', observed }
  const month = now.toISOString().slice(0, 7) // 与生产脚本的 currentMonth 一致
  if (d?.status === 'partial') return { ...base, status: 'broken', lag: null, detail: '部分 ETF 行情抓取失败，请核对价格缓存。' }
  if (d?.current === null && d.until && typeof d.until === 'string' && month > d.until)
    return { ...base, status: 'ok', lag: null, detail: '已过预估期，继续核对月度冻结。' }
  if (current?.period === null && current.month === month && common && d?.status === 'complete'
    && common === d.asOf && common === previousTradingDay('us', month + '-01') && common === latestReadySession('us', now))
    return { ...base, status: 'pending', lag: null, detail: `行情截至 ${common}，等待本月首个交易日收盘数据。` }
  if (!period && common) return { ...base, status: 'broken', lag: null, detail: `行情截至 ${common}，缺少本月预估，请检查各 ETF 价格。` }
  if (common && period !== common) return { ...base, status: 'broken', lag: null, detail: '各 ETF 共同收盘日与预估日期不一致。' }
  return { ...base, ...readingStatus({ observed, threshold: FRESHNESS.dailyQuote, now, market: 'us', notBefore: '2026-12-07' }) }
}

/** 各影子记录的更新检查（data = 对应文件解析后的对象） */
export function shadowChecks(key: ShadowKey, data: unknown, now: Date): Check[] {
  const d = obj(data)
  switch (key) {
    case 'vt3': {
      const observed = str(obj(d?.current)?.date)
      const lastFrozen = lastMonthOf(arr(d?.rows))
      return [
        { label: '当月读数', observed, ...readingStatus({ observed, threshold: FRESHNESS.dailyQuote, now, market: 'us' }) },
        { label: '月末冻结', observed: lastFrozen, ...frozenStatus({ lastFrozen, since: str(d?.since) ?? '2026-11', now }) },
      ]
    }
    case 'defensive': {
      const lastFrozen = lastMonthOf(arr(d?.rows))
      return [
        etfEstimate(d, now),
        // 研究口径数据晚 1–2 个月，脚本写定「超过 3 个月仍缺则带缺项冻结」，冻结宽限放宽到 93 天
        { label: '月度冻结', observed: lastFrozen, ...frozenStatus({ lastFrozen, since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now, graceDays: 93 }) },
      ]
    }
    case 'sector': {
      const lastFrozen = lastMonthOf(arr(d?.rows))
      return [
        etfEstimate(d, now),
        { label: '月度冻结', observed: lastFrozen, ...frozenStatus({ lastFrozen, since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now }) },
      ]
    }
    case 'style': {
      const observed = observedForMonth(str(obj(d?.radar)?.month), now)
      const lastFrozen = lastMonthOf(arr(d?.rows))
      return [
        { label: '风格读数', observed, ...readingStatus({ observed, threshold: FRESHNESS.monthly, now }) },
        { label: '月度冻结', observed: lastFrozen, ...frozenStatus({ lastFrozen, since: str(d?.since) ?? '2026-12', until: str(d?.until) ?? '2027-11', now }) },
      ]
    }
    case 'late': {
      const observed = observedForMonth(str(obj(d?.current)?.month), now)
      const lastFrozen = lastMonthOf(arr(d?.rows))
      return [
        { label: '当月预估', observed, ...readingStatus({ observed, threshold: FRESHNESS.monthly, now }) },
        { label: '月度冻结', observed: lastFrozen, ...frozenStatus({ lastFrozen, since: str(d?.since) ?? '2026-11', now, graceDays: 93 }) },
      ]
    }
    case 'etf': {
      const l = obj(d?.latest)
      const checks: Check[] = [
        { label: '每日快照', observed: str(l?.asOf), ...readingStatus({ observed: str(l?.asOf), threshold: FRESHNESS.dailyQuote, now, market: 'cn' }) },
      ]
      const inc = etfSnapshotCompleteness(data)
      if (inc.latestIncomplete) {
        // 当天快照缺行情：数据还在更新，但这一天的记录已经残缺（冻结后不回改），按「中断」提醒尽快补跑
        checks.push({ label: '快照完整', observed: inc.latestAsOf, status: 'broken', lag: null, detail: `最新快照 ${inc.latestAsOf} 不完整：${inc.latestMissing ?? '部分'} 只 ETF 行情没取到` })
      } else if (l) {
        checks.push({ label: '快照完整', observed: inc.latestAsOf, status: 'ok', lag: null, detail: `最新快照 ${inc.latestAsOf ?? '—'} 完整` })
      }
      return checks
    }
  }
}

export type EtfCompleteness = {
  latestAsOf: string | null
  latestIncomplete: boolean
  latestMissing: number | null
  /** history 里标为不完整的快照日期（升序） */
  incomplete: string[]
  /** history 里有快照的日期（升序） */
  dates: string[]
}

/** ETF 影子快照的完整性：最新一份是否缺行情、历史上哪些交易日的快照不完整 */
export function etfSnapshotCompleteness(data: unknown): EtfCompleteness {
  const d = obj(data)
  const l = obj(d?.latest)
  const history = arr(d?.history).map(obj).filter((h): h is Obj => !!h)
  const missingCount = num(obj(l?.summary)?.missing) ?? (Array.isArray(l?.missing) ? (l?.missing as unknown[]).length : num(l?.missing))
  return {
    latestAsOf: str(l?.asOf),
    latestIncomplete: !!l && (l.complete === false || (missingCount ?? 0) > 0),
    latestMissing: missingCount,
    incomplete: history.filter(h => h.complete === false).map(h => str(h.asOf)).filter((x): x is string => !!x).sort(),
    dates: history.map(h => str(h.asOf)).filter((x): x is string => !!x).sort(),
  }
}
