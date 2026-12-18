import { describe, expect, it } from 'vitest'
import type { Health } from './health'
import type { Episode } from './alertTypes'
import { buildStrategyFeed } from './pushFeed'

const now = new Date('2026-12-18T03:00:00Z')
const ep = (o: Partial<Episode> = {}): Episode => ({
  kind: 'behind', anchor: '2026-11-01', triggered: '2026-11-20', triggerValue: -0.04,
  ended: null, worst: -0.05, worstDate: '2026-12-01', current: -0.035, ...o,
})
const row = (o: Record<string, unknown> = {}): Health => ({
  record: { id: 'a', name: '策略甲' },
  problem: false, results: [], history: [],
  metrics: { trail: [{ date: '2026-12-17' }] },
  path: { mode: 'ready', benchmark: '沪深300' },
  ...o,
}) as unknown as Health

describe('buildStrategyFeed', () => {
  it('未解除的落后与回撤预警', () => {
    const f = buildStrategyFeed([row({ history: [ep(), ep({ kind: 'drawdown', triggerValue: -0.06 })] })], now)
    expect(f).toMatchObject({ version: 1, generatedAt: now.toISOString(), unavailable: 0, total: 1 })
    expect(f.events).toEqual([
      { id: 'a', name: '策略甲', asOf: '2026-12-17', kind: 'behind', triggered: '2026-11-20', ended: null,
        triggerValue: -0.04, current: -0.035, benchmark: '沪深300', anchor: '2026-11-01' },
      { id: 'a', name: '策略甲', asOf: '2026-12-17', kind: 'drawdown', triggered: '2026-11-20', ended: null,
        triggerValue: -0.06, current: -0.035, benchmark: '沪深300', anchor: '2026-11-01' },
    ])
  })
  it('14 天内（含）解除的保留，更早的丢弃', () => {
    const f = buildStrategyFeed([row({ history: [
      ep({ ended: '2026-12-04', current: 0 }), ep({ ended: '2026-12-03', current: 0 }),
    ] })], now)
    expect(f.events).toHaveLength(1)
    expect(f.events[0]).toMatchObject({ ended: '2026-12-04', current: 0 })
  })
  it('正式判定只取 failed，无需 metrics，label 原样', () => {
    const f = buildStrategyFeed([row({ metrics: null, path: undefined, results: [
      { failed: true, date: '2026-12-10', label: '前推不成立' },
      { failed: false, date: '2026-12-10', label: '前推确认' },
    ] })], now)
    expect(f.events).toEqual([{ id: 'a', name: '策略甲', asOf: '2026-12-10', kind: 'failed', label: '前推不成立' }])
  })
  it('problem 行只计 unavailable，不发任何事件', () => {
    const f = buildStrategyFeed([row({ problem: true, history: [ep()], results: [{ failed: true, date: 'x', label: 'y' }] }), row()], now)
    expect(f).toMatchObject({ events: [], unavailable: 1, total: 2 })
  })
  it('非正式可比路径不发预警：非 ready、参考路径、无 metrics', () => {
    const h = [ep()]
    const f = buildStrategyFeed([
      row({ history: h, path: { mode: 'waiting', benchmark: 'b' } }),
      row({ history: h, path: { mode: 'ready', benchmark: 'b', reference: true } }),
      row({ history: h, metrics: null }),
    ], now)
    expect(f.events).toEqual([])
  })
  it('错源：日期以 UTC 当日计算', () => {
    const late = new Date('2026-12-18T23:59:59Z')
    const f = buildStrategyFeed([row({ history: [ep({ ended: '2026-12-04', current: 0 })] })], late)
    expect(f.events).toHaveLength(1)
    const next = new Date('2026-12-19T00:00:00Z')
    expect(buildStrategyFeed([row({ history: [ep({ ended: '2026-12-04', current: 0 })] })], next).events).toEqual([])
  })
})
