import { styleRatio } from '../../../train/notes-site/src/lib/chart-indicators'
import { bullLookup } from '../../../train/notes-site/src/lib/kd10-signals'
import { backtestPlan, PLAN_COST, PLAN_WARMUP, type PlanKey } from '../../../train/notes-site/src/lib/plan-trades'
import { calculateGrid } from '../../../train/notes-site/src/lib/grid-trading'

type Bar = [date: string, open: number, high: number, low: number, close: number]
type Entry = { code: string; name: string; kind: 'etf' | 'index'; bars: Bar[] }
type Snapshot = { end: string; requested: number; missing: { code: string; name: string; kind: string; reason: string }[]; entries: Entry[] }

const schemes: PlanKey[] = ['hs', 'cyb', 'macd']
const round = (x: number) => +x.toFixed(6)
const gridInitialBudget = 10_000
const gridBudget = 1_000
const gridInitialPrice = 4
const gridStep = 0.10
const gridReversal = 0.02

function datesBefore(asOf: string, years: number) {
  const [year, month, date] = asOf.split('-')
  return `${Number(year) - years}-${month}-${date}`
}

export function compute(snapshot: Snapshot) {
  const calendar = snapshot.entries.find(entry => entry.code === '000300')?.bars.map(([date]) => date)
  if (!calendar?.length) throw new Error('缺少沪深 300 交易日序列')
  const windows = [
    { id: 'all', label: '全部历史', from: '2004-01-01', to: snapshot.end },
    { id: 'early', label: '2004–2010', from: '2004-01-01', to: '2010-12-31' },
    { id: 'middle', label: '2011–2018', from: '2011-01-01', to: '2018-12-31' },
    { id: 'recent', label: '2019 起', from: '2019-01-01', to: snapshot.end },
    { id: 'since2021', label: '2021 年起', from: '2021-01-01', to: snapshot.end },
    { id: 'ten', label: '近十年', from: datesBefore(snapshot.end, 10), to: snapshot.end },
    { id: 'five', label: '近五年', from: datesBefore(snapshot.end, 5), to: snapshot.end },
  ].map(window => {
    const sessions = calendar.filter(date => date >= window.from && date <= window.to)
    return { ...window, firstSession: sessions[0], lastSession: sessions.at(-1) }
  })
  const entries = snapshot.entries.map(({ bars, ...entry }) => ({
    ...entry, bars: bars.map(([date, open, high, low, close]) => ({ date, open, high, low, close })),
  }))
  function ratio(growth: string, defensive: string) {
    const growthBars = entries.find(x => x.code === growth)?.bars ?? []
    const defensiveBars = entries.find(x => x.code === defensive)?.bars ?? []
    const points = styleRatio(growthBars, defensiveBars)
    const first = points.find(x => x.bull !== null)?.date
    if (!first) throw new Error(`择时序列不完整：${growth}/${defensive}`)
    return { first, bull: bullLookup(points) }
  }
  const timing = {
    etf: { hs: ratio('000300', '510880'), cyb: ratio('159915', '510880') },
    index: { hs: ratio('000300', '000015'), cyb: ratio('399006', '000015') },
  }
  const coverage = Object.fromEntries(Object.entries(timing).map(([kind, v]) => [kind, { hs: v.hs.first, cyb: v.cyb.first }]))
  function run(entry: typeof entries[number], key: PlanKey, window: { from: string; to: string }) {
    const signal = key === 'macd' ? undefined : timing[entry.kind][key]
    const from = signal && signal.first > window.from ? signal.first : window.from
    if (from > window.to) return null
    const r = backtestPlan(key, entry.bars, signal?.bull ?? (() => undefined), { from, to: window.to })
    if (!r || r.hold === undefined) return null
    // 持有对照与 Train 研究引擎的首日信号、次日开盘成交和期末扣费一致。
    const rows = entry.bars.slice(entry.bars.findIndex(b => b.date === r.first)).filter(b => b.date <= r.last)
    const shares = 1 / (rows[1].open * (1 + PLAN_COST))
    let peak = 1
    let holdMdd = 0
    for (const bar of rows.slice(1)) {
      const value = shares * bar.close * (bar.date === r.last ? 1 - PLAN_COST : 1)
      peak = Math.max(peak, value)
      holdMdd = Math.min(holdMdd, value / peak - 1)
    }
    return {
      from: r.first, to: r.last, sessions: r.sessions, years: round(r.years),
      total: round(r.total), cagr: r.cagr === undefined ? null : round(r.cagr), mdd: round(r.mdd),
      trades: r.natural, hold: round(r.hold), holdMdd: round(holdMdd),
      holdCagr: r.cagr === undefined ? null : round(Math.expm1(Math.log1p(r.hold) / r.years)),
      ...tradeStats(r),
    }
  }
  // 与 Train 网格详情页「方案卡片」同一组字段：卡玛、完成交易（赚 / 亏）、胜率、盈亏比、单笔平均、单笔最好 / 最差
  function tradeStats(r: NonNullable<ReturnType<typeof backtestPlan>>) {
    const opt = (x: number | undefined) => x === undefined ? null : round(x)
    return {
      calmar: opt(r.calmar), wins: r.wins, winRate: opt(r.winRate), payoff: opt(r.payoff),
      avgRet: opt(r.avgRet), best: opt(r.best), worst: opt(r.worst),
    }
  }
  function grid(entry: typeof entries[number], window: { from: string; to: string }) {
    if (entry.kind !== 'etf') return null
    const bars = entry.bars.filter(b => b.date >= window.from && b.date <= window.to)
    if (bars.length < 120) return null
    // 统一模拟份额的首日价格，固定步长和整手约束在不同 ETF 上具有同一含义。
    const scale = gridInitialPrice / bars[0].close
    const normalized = bars.map(({ date, open, high, low, close }) => ({
      date, open: open * scale, high: high * scale, low: low * scale, close: close * scale,
    }))
    const last = normalized.at(-1)!
    const initialShares = gridInitialBudget / gridInitialPrice
    const result = calculateGrid({
      code: entry.code, name: entry.name, date: normalized[0].date,
      initialPrice: gridInitialPrice, initialShares, initialAmount: gridInitialBudget,
      step: gridStep, rebound: gridReversal, pullback: gridReversal, gridAmount: gridBudget,
    }, normalized)
    // 网格引擎动态增加占用本金。保留原口径的盈亏和峰值占用，避免按初始投入算年化。
    return {
      from: bars[0].date, to: last.date, initial: gridInitialBudget,
      pnl: round(result.pnl), maxCapital: round(result.maxCapital), buys: result.buys, sells: result.sells,
      holdPnl: round(initialShares * (last.close - gridInitialPrice) - 5),
    }
  }
  const items = entries.map(entry => {
    const results = Object.fromEntries(windows.map(window => [window.id, {
      ...Object.fromEntries(schemes.map(key => [key, run(entry, key, window)])),
      grid: grid(entry, window),
    }]))
    const yearly = []
    for (let year = Number(entry.bars[0].date.slice(0, 4)); year <= Number(snapshot.end.slice(0, 4)); year++) {
      const window = { from: `${year}-01-01`, to: `${year}-12-31` }
      const plans = Object.fromEntries(schemes.map(key => {
        const value = run(entry, key, window)
        return [key, value ? {
          total: value.total, hold: value.hold, mdd: value.mdd, from: value.from, to: value.to, sessions: value.sessions,
          trades: value.trades, wins: value.wins, winRate: value.winRate, payoff: value.payoff,
          avgRet: value.avgRet, best: value.best, worst: value.worst,
        } : null]
      }))
      if (Object.values(plans).some(Boolean)) yearly.push({ year, plans })
    }
    return {
      code: entry.code, name: entry.name, kind: entry.kind, firstBar: entry.bars[0].date,
      lastBar: entry.bars.at(-1)!.date, results, yearly,
    }
  })
  return { end: snapshot.end, requested: snapshot.requested, missing: snapshot.missing, windows, coverage, items,
    params: { warmup: PLAN_WARMUP, cost: PLAN_COST, gridInitialBudget, gridBudget, gridInitialPrice, gridStep, gridReversal } }
}
