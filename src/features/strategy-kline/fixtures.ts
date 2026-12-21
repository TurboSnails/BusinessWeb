// 测试夹具（符合 types.ts）：真实数据尚未生成时，开发与测试用。
import type { BarSeries, KlineIndex, StrategyTrack, StrategySummary, TradeEvent } from './types'

export const summary = (over: Partial<StrategySummary> = {}): StrategySummary => ({
  ruleText: '收盘跌破 200 日均线就卖出，站上就买回。',
  windowLabel: '2024-01 至 2026-11（夹具）',
  tradeCount: 3, winCount: 2, current: '持有（仓位 100%）',
  strategy: { cagr: 0.31, mdd: -0.28 }, benchmark: { label: '一直持有', cagr: 0.27, mdd: -0.5 },
  caveat: '夹具数据，不是真实结果。', ...over,
})

const day = (i: number): string => new Date(Date.UTC(2024, 0, 1) + i * 86400000).toISOString().slice(0, 10)

/** 约 1000 个日历日（跳周末前不做，足够测试用） */
export function makeBars(over: Partial<BarSeries> = {}, n = 1000): BarSeries {
  const bars = Array.from({ length: n }, (_, i) => {
    const c = 100 + i * 0.1 + Math.sin(i / 9) * 5
    return [day(i), c - 0.5, c + 1, c - 1, c, 1000 + i] as [string, number, number, number, number, number]
  })
  return { seriesId: 'fx-usd', code: 'FX', name: '夹具标的', currency: 'USD', adjust: 'adjclose', freq: 'D', shape: 'ohlc', bars, source: '夹具', frozen: { file: 'fx.json', sha: 'abcdef123456' }, ...over }
}

export const closeOnlyBars = (): BarSeries => {
  const b = makeBars({ shape: 'close' }, 300)
  return { ...b, bars: (b.bars as Array<[string, number, number, number, number]>).map(r => [r[0], r[4]] as [string, number]) }
}

export const TRADES: TradeEvent[] = [
  { signal: day(100), exec: day(101), execAt: 'open', effective: day(101), side: 'buy', targetWeight: 1, price: 111, status: 'filled', reason: '收盘 111 站上 200 日均线 105', segment: 'research' },
  { signal: day(300), exec: day(301), execAt: 'open', effective: day(302), side: 'sell', targetWeight: 0, price: 130, status: 'filled', reason: '收盘 130 跌破 200 日均线 132', ret: -0.05, benchRet: -0.2, segment: 'research' },
  { signal: day(500), exec: null, execAt: null, effective: null, side: 'buy', targetWeight: 1, status: 'pending', reason: '收盘 150 站上 200 日均线 140', segment: 'forward' },
]

export const timingTrack = (over: Partial<StrategyTrack> = {}): StrategyTrack => ({
  entryId: 'fx-timing', rankId: 'fx', view: 'timing',
  identity: { study: 'L-000 夹具', researchDir: 'docs/research/fx', engine: 'fx.py', candidate: 'K1', benchmark: 'B0 满仓持有' },
  summary: summary(),
  segments: [{ kind: 'research', from: day(0), to: day(449), label: '原研究' }, { kind: 'forward', from: day(450), to: null, label: '前推' }],
  series: [{ seriesId: 'fx-usd', code: 'FX', name: '夹具标的', role: 'traded' }],
  trades: TRADES,
  positions: [[day(0), 0], [day(101), 1], [day(301), 0]],
  nav: { freq: 'M', strategy: [[day(0), 1], [day(500), 1.5], [day(900), 1.8]], benchmark: [[day(0), 1], [day(500), 1.2], [day(900), 1.4]] },
  overlays: [{ id: 'ma200', label: 'MA200', type: 'line', pane: 'main', points: [[day(200), 120], [day(900), 190]] }],
  reconcile: { ref: 'fx/results.json:k1', expected: { cagr: 0.31, mdd: -0.28, firstDay: day(0), lastDay: day(999) }, recomputed: { cagr: 0.3102, mdd: -0.2799, firstDay: day(0), lastDay: day(999) }, tol: 0.0005, checks: [{ name: '买卖次数', ok: true }], basis: 'daily, net of 0.1% one-way' },
  notes: ['夹具：复权收盘价'],
  ...over,
})

export const eventsTrack = (): StrategyTrack => timingTrack({
  entryId: 'fx-events', view: 'events',
  trades: [
    { signal: day(100), exec: day(101), execAt: 'close', effective: day(102), side: 'switch', targetWeight: 1, price: 111, status: 'filled', reason: '春节前 3 天换入', ret: null, segment: 'research' },
    { signal: day(110), exec: day(111), execAt: 'close', effective: day(112), side: 'switch', targetWeight: 0, price: 114, status: 'filled', reason: '春节后 3 天换回', ret: 0.03, benchRet: 0.01, segment: 'research' },
  ],
  positions: undefined,
})

export const tiersTrack = (): StrategyTrack => timingTrack({
  entryId: 'fx-tiers', view: 'tiers', series: [], trades: undefined, positions: undefined, overlays: undefined,
  tiers: [
    { date: day(0), from: null, to: '中性', equityShare: 0.6, reason: '五项读数中性' },
    { date: day(200), from: '中性', to: '防守', equityShare: 0.2, reason: '信用利差走阔' },
  ],
})

export const makeIndex = (rankId: string, over: Partial<KlineIndex['ranks'][string]> = {}): KlineIndex => ({
  ranks: { [rankId]: { entries: [{ entryId: 'fx-timing', label: '夹具 K1', view: 'timing', summary: summary() }], ...over } },
})
