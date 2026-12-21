import { describe, expect, it } from 'vitest'
import { decimate, holdBands, mergeBars, roundTrips, readingsAt, isRedUpCurrency, markerSpecs, positionAt, rangeStart, reconcileProblem, retLine, segmentLines, tradeWindows } from './model'
import { TRADES, eventsTrack, makeBars, timingTrack } from './fixtures'

describe('model', () => {
  it('对账：误差在容差内通过，超差、起止日不符、逐项核对失败各给出原因', () => {
    const r = timingTrack().reconcile
    expect(reconcileProblem(r)).toBeNull()
    expect(reconcileProblem({ ...r, recomputed: { ...r.recomputed, cagr: 0.35 } })).toContain('年化')
    expect(reconcileProblem({ ...r, recomputed: { ...r.recomputed, mdd: -0.4 } })).toContain('最大回撤')
    expect(reconcileProblem({ ...r, recomputed: { ...r.recomputed, lastDay: '2020-01-01' } })).toContain('起止日')
    expect(reconcileProblem({ ...r, checks: [{ name: '买卖次数', ok: false, detail: '少 1 笔' }] })).toContain('买卖次数')
  })

  it('信号是空心、成交是实心；待成交只有空心；无成交价时用当日收盘', () => {
    const specs = markerSpecs(TRADES, () => ({ high: 110, low: 90, close: 100 }))
    expect(specs.filter(s => s.tradeIndex === 0).map(s => [s.kind, s.hollow])).toEqual([['signal', true], ['exec', false]])
    expect(specs.filter(s => s.tradeIndex === 2).map(s => [s.kind, s.hollow])).toEqual([['signal', true]])
    // 买画在 K 线下方（锚点取最低价），卖画在上方（最高价）
    expect(specs.find(s => s.tradeIndex === 0 && s.kind === 'exec')).toMatchObject({ below: true, anchor: 90 })
    expect(specs.find(s => s.tradeIndex === 1 && s.kind === 'signal')).toMatchObject({ below: false, anchor: 110 })
    expect(markerSpecs([{ ...TRADES[0], price: 5 }], () => null).find(s => s.kind === 'exec')?.anchor).toBe(5)
  })

  it('前推等分段画竖线，暖机和原研究不画', () => {
    const lines = segmentLines(timingTrack().segments)
    expect(lines).toHaveLength(1)
    expect(lines[0].label).toBe('正式前推起点')
  })

  it('区间起点、仓位查询、持仓带', () => {
    expect(rangeStart('2026-12-18', '3y')).toBe('2023-12-18')
    expect(rangeStart('2026-12-18', 'all')).toBeNull()
    const p: Array<[string, number]> = [['2024-01-02', 0], ['2024-03-01', 1], ['2024-06-01', 0]]
    expect(positionAt(p, '2023-12-31')).toBeNull()
    expect(positionAt(p, '2024-03-01')).toBe(1)
    expect(positionAt(p, '2024-12-31')).toBe(0)
    expect(holdBands(p, '2024-12-31')).toEqual([{ from: '2024-03-01', to: '2024-06-01', weight: 1 }])
  })

  it('往返笔：买→卖配对，没卖出的是持有中；副图读数按日取', () => {
    expect(roundTrips(TRADES)).toEqual([{ open: 0, close: 1 }, { open: 2, close: null }])
    expect(readingsAt([{ label: 'DIF', points: [['2024-01-02', 1.23456789]] }, { label: 'DEA', points: [['2024-01-02', 0.5]] }], '2024-01-02')).toBe('DIF 1.2346，DEA 0.5')
  })

  it('A 股港股红涨，美股加密绿涨', () => {
    expect(isRedUpCurrency('CNY')).toBe(true)
    expect(isRedUpCurrency('HKD')).toBe(true)
    expect(isRedUpCurrency('USD')).toBe(false)
  })

  it('收益一行写出这一段与同期一直持有；抽稀保留首尾；逐笔配对窗口', () => {
    expect(retLine(TRADES[1])).toContain('-5.0%')
    expect(retLine(TRADES[1])).toContain('一直持有 -20.0%')
    const rows = Array.from({ length: 1000 }, (_, i) => i)
    const d = decimate(rows, 100)
    expect(d).toHaveLength(100)
    expect([d[0], d.at(-1)]).toEqual([0, 999])
    expect(tradeWindows(eventsTrack().trades!)).toHaveLength(1)
  })

  it('readings-only 对账：cagr/mdd 为 null 不比较数字，起止日不符仍报', () => {
    const r = timingTrack().reconcile
    const ro = { ...r, mode: 'readings-only' as const, expected: { ...r.expected, cagr: null, mdd: null }, recomputed: { ...r.recomputed, cagr: null, mdd: null } }
    expect(reconcileProblem(ro)).toBeNull()
    expect(reconcileProblem({ ...ro, recomputed: { ...ro.recomputed, lastDay: '2020-01-01' } })).toContain('起止日')
  })

  it('多分片合并：按日期去重、排序、裁到条目窗口', () => {
    const a = makeBars({ seriesId: 'a' }, 10), b = makeBars({ seriesId: 'b' }, 10)
    const shifted = { ...b, bars: (b.bars as Array<[string, number, number, number, number, number]>).slice(5).map(r => [new Date(Date.parse(r[0]) + 5 * 86400000).toISOString().slice(0, 10), ...r.slice(1)] as typeof r) }
    const m = mergeBars([shifted, a], [{ kind: 'research', from: '2024-01-03', to: '2024-01-12', label: '' }])
    const days = (m.bars as unknown as Array<[string]>).map(x => x[0])
    expect(days[0]).toBe('2024-01-03')
    expect(days.at(-1)).toBe('2024-01-12')
    expect(new Set(days).size).toBe(days.length)
    expect([...days].sort()).toEqual(days)
  })

  it('带 legs 的逐笔按标的暴露配对：换回别的资产才算平仓', () => {
    const t = (signal: string, code: string) => ({ ...TRADES[0], signal, exec: signal, side: 'switch' as const, legs: [{ code, weight: 1 }] })
    const w = tradeWindows([t('2020-01-01', 'SLV'), t('2020-03-01', 'SPY'), t('2020-06-01', 'SLV')], 'SLV')
    expect(w.map(x => [x.from, x.to])).toEqual([['2020-01-01', '2020-03-01'], ['2020-06-01', null]])
  })
})
