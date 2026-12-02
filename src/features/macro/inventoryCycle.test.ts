import { describe, expect, it } from 'vitest'
import { inventoryReading, nextMonth, pairSameMonth, phaseRuns, phaseStats, shortRuns, type MonthPoint } from './inventoryCycle'

const pts = (start: string, values: number[]): MonthPoint[] => {
  let m = start
  return values.map(v => { const row: MonthPoint = [`${m}-28`, v]; m = nextMonth(m); return row })
}

describe('库存周期：同月配对', () => {
  it('最新 PMI 比 PPI 早公布一个月时，不拿本月 PMI 配上月 PPI', () => {
    const pmi: MonthPoint[] = [['2026-09-30', 51], ['2026-10-31', 50.2], ['2026-11-30', 49.4]]
    const ppi: MonthPoint[] = [['2026-09-30', 4.8], ['2026-10-31', 5.7]]
    const r = inventoryReading(pmi, ppi)!
    expect(r.latest).toEqual({ month: '2026-10', pmi: 50.2, ppi: 5.7, phase: '主动补库' })
    expect(r.pending).toEqual([{ month: '2026-11', pmi: 49.4 }])
    expect(r.months).toBe(2)
    expect(r.since).toBe('2026-09')
  })

  it('只保留两项都有的月份，日期按月对齐（月末日不同也能配上）', () => {
    expect(pairSameMonth([['2026-01-31', 49], ['2026-02-28', 51]], [['2026-02-27', -1], ['2026-03-31', 1]]))
      .toEqual([{ month: '2026-02', pmi: 51, ppi: -1, phase: '被动去库' }])
  })

  it('持续月数遇到缺月就停，并标明是缺月中断', () => {
    const pmi = [...pts('2026-01', [51, 51]), ...pts('2026-04', [51, 51])]
    const ppi = pts('2026-01', [1, 1, 1, 1, 1])
    const r = inventoryReading(pmi, ppi)!
    expect(r.latest.month).toBe('2026-05')
    expect(r.months).toBe(2)
    expect(r.since).toBe('2026-04')
    expect(r.stoppedByGap).toBe(true)
  })

  it('持续月数遇到阶段变化就停', () => {
    const r = inventoryReading(pts('2026-01', [49, 51, 51, 51]), pts('2026-01', [1, 1, 1, 1]))!
    expect(r.months).toBe(3)
    expect(r.since).toBe('2026-02')
    expect(r.stoppedByGap).toBe(false)
  })

  it('没有任何同月读数返回 null', () => {
    expect(inventoryReading([['2026-11-30', 49]], [['2026-10-31', 1]])).toBeNull()
    expect(inventoryReading([], [])).toBeNull()
  })

  it('阈值沿用 PMI ≥ 50、PPI ≥ 0（边界值归入上方）', () => {
    expect(pairSameMonth([['2026-01-31', 50]], [['2026-01-31', 0]])[0].phase).toBe('主动补库')
  })
})

describe('库存周期：逐月阶段时间轴', () => {
  const months = pairSameMonth(pts('2025-01', [49, 49, 51, 51, 51, 49, 49, 51]), pts('2025-01', [-1, -1, -1, 1, 1, 1, -1, -1]))

  it('相邻同阶段并成一段，按时间顺序', () => {
    expect(phaseRuns(months)).toEqual([
      { phase: '主动去库', from: '2025-01', to: '2025-02', months: 2 },
      { phase: '被动去库', from: '2025-03', to: '2025-03', months: 1 },
      { phase: '主动补库', from: '2025-04', to: '2025-05', months: 2 },
      { phase: '被动补库', from: '2025-06', to: '2025-06', months: 1 },
      { phase: '主动去库', from: '2025-07', to: '2025-07', months: 1 },
      { phase: '被动去库', from: '2025-08', to: '2025-08', months: 1 },
    ])
  })

  it('缺月处另起一段，不把缺口两侧连起来', () => {
    const gap = pairSameMonth([...pts('2025-01', [51]), ...pts('2025-03', [51])], pts('2025-01', [1, 1, 1]))
    expect(phaseRuns(gap).map(r => [r.from, r.to])).toEqual([['2025-01', '2025-01'], ['2025-03', '2025-03']])
  })

  it('各阶段段数、持续月数中位数与占比', () => {
    const s = phaseStats(months)
    expect(s.find(x => x.phase === '主动去库')).toEqual({ phase: '主动去库', runs: 2, median: 1.5, longest: 2, share: 3 / 8 })
    expect(s.find(x => x.phase === '被动补库')?.runs).toBe(1)
    expect(shortRuns(months)).toBe(6)
  })

  it('跨年月份递推', () => {
    expect(nextMonth('2025-12')).toBe('2026-01')
    expect(nextMonth('2025-09')).toBe('2025-10')
  })
})
