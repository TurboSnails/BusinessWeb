import { describe, expect, it } from 'vitest'
import { syntheticBars } from '../__fixtures__/synthetic'
import {
  INDICATOR_KEYS, MAX_MA_PERIODS, availability, canAddInstance, clampParams, computeInstance, countInstances,
  defaultInstance, describeInstance, getIndicatorDef, keyFromUrlKey, linesOf, normalizeInstances,
} from './registry'
import type { IndicatorInstance } from './types'

const OLD_DEFAULT: IndicatorInstance[] = [
  { key: 'sma', params: { periods: [5, 10, 20, 60] } },
  { key: 'vol', params: {} },
  { key: 'macd', params: { fast: 12, slow: 26, signal: 9 } },
]

describe('注册表', () => {
  it('每个指标都有定义，副图纵轴与参考线按口径表', () => {
    expect(INDICATOR_KEYS).toHaveLength(10)
    expect(getIndicatorDef('rsi').scale).toEqual({ mode: 'fixed', min: 0, max: 100 })
    expect(getIndicatorDef('rsi').guides).toEqual([30, 70])
    expect(getIndicatorDef('kdj').scale).toEqual({ mode: 'fixed', min: 0, max: 100 })
    expect(getIndicatorDef('kdj').guides).toEqual([20, 80])
    expect(getIndicatorDef('macd').guides).toEqual([0])
    expect(getIndicatorDef('boll').placement).toBe('overlay')
    expect(getIndicatorDef('vwap').intradayOnly).toBe(true)
    expect(keyFromUrlKey('ma')).toBe('sma')
    expect(keyFromUrlKey('MACD')).toBe('macd')
    expect(keyFromUrlKey('foo')).toBeNull()
  })

  it('compute 输出与输入等长', () => {
    const bars = syntheticBars({ seed: 3, count: 80 })
    for (const key of INDICATOR_KEYS) {
      const out = computeInstance(defaultInstance(key), bars)
      for (const series of Object.values(out)) expect(series, key).toHaveLength(80)
    }
  })

  it('均线组每个周期一条线，描述按实例', () => {
    expect(linesOf(OLD_DEFAULT[0]).map(l => l.id)).toEqual(['ma5', 'ma10', 'ma20', 'ma60'])
    expect(describeInstance(OLD_DEFAULT[0])).toBe('MA 5,10,20,60')
    expect(describeInstance({ key: 'boll', params: { n: 20, k: 2 } })).toBe('BOLL(20,2)')
    expect(describeInstance({ key: 'obv', params: {} })).toBe('OBV')
  })
})

describe('参数夹取', () => {
  it('rsi:0 夹到下限 2 并给出说明', () => {
    const r = clampParams('rsi', { n: 0 })
    expect(r.params).toEqual({ n: 2 })
    expect(r.adjusted.join()).toMatch(/已调整为 2/)
  })

  it('整数参数四舍五入，BOLL 的 k 可为小数', () => {
    expect(clampParams('boll', { n: 20.4, k: 2.5 }).params).toEqual({ n: 20, k: 2.5 })
    expect(clampParams('boll', { n: 20, k: 99 }).params).toEqual({ n: 20, k: 5 })
  })

  it('缺参数取默认值，不算调整', () => {
    const r = clampParams('kdj', {})
    expect(r.params).toEqual({ n: 9, m1: 3, m2: 3 })
    expect(r.adjusted).toEqual([])
  })

  it('均线组：去重排序、每个元素夹取、最多 6 个周期、空列表退回默认', () => {
    expect(clampParams('sma', { periods: [20, 5, 20, 1, 999] }).params.periods).toEqual([2, 5, 20, 250])
    const many = clampParams('sma', { periods: [3, 5, 8, 10, 20, 30, 60, 120] })
    expect(many.params.periods).toHaveLength(MAX_MA_PERIODS)
    expect(many.adjusted.join()).toMatch(/最多 6 个周期/)
    expect(clampParams('ema', { periods: [] }).params.periods).toEqual([12, 26])
  })

  it('MACD 快线须小于慢线', () => {
    const r = clampParams('macd', { fast: 30, slow: 20, signal: 9 })
    expect(r.params.fast as number).toBeLessThan(r.params.slow as number)
    expect(r.adjusted.length).toBeGreaterThan(0)
  })
})

describe('实例计数与上限', () => {
  it('旧默认（SMA 5/10/20/60 + VOL + MACD）：均线组算 1 个主图实例，主图还能再加 2 个', () => {
    expect(countInstances(OLD_DEFAULT)).toEqual({ overlay: 1, pane: 2 })
    expect(canAddInstance(OLD_DEFAULT, 'boll').ok).toBe(true)
    const two = [...OLD_DEFAULT, defaultInstance('boll')]
    expect(canAddInstance(two, 'ema').ok).toBe(true)
    const full = [...two, defaultInstance('ema')]
    expect(countInstances(full).overlay).toBe(3)
    expect(canAddInstance(full, 'vwap')).toEqual({ ok: false, reason: '主图最多 3 个指标' })
  })

  it('副图最多 3 个；同一键不能加两次', () => {
    const panes = [...OLD_DEFAULT, defaultInstance('rsi')]
    expect(canAddInstance(panes, 'kdj')).toEqual({ ok: false, reason: '副图最多 3 个' })
    expect(canAddInstance(OLD_DEFAULT, 'macd')).toEqual({ ok: false, reason: '已添加' })
  })

  it('规范化：丢弃未知键；同一键后一个覆盖前一个；副图按顺序保留前 3 个', () => {
    const r = normalizeInstances([
      { key: 'sma', params: { periods: [5] } },
      { key: 'nope', params: {} },
      { key: 'vol' }, { key: 'macd' }, { key: 'rsi', params: { n: 6 } }, { key: 'kdj' },
      { key: 'sma', params: { periods: [10, 20] } },
      'garbage',
    ])
    expect(r.instances.map(i => i.key)).toEqual(['vol', 'macd', 'rsi', 'sma'])
    expect(r.instances.find(i => i.key === 'sma')!.params.periods).toEqual([10, 20])
    expect(r.instances.find(i => i.key === 'rsi')!.params.n).toBe(6)
    expect(r.notes.join('；')).toMatch(/未知指标 nope/)
    expect(r.notes.join('；')).toMatch(/KDJ 超出副图上限/)
  })
})

describe('可用性', () => {
  const bars = syntheticBars({ seed: 5, count: 30 })
  it('VWAP 只用于分钟周期', () => {
    expect(availability(defaultInstance('vwap'), bars, { intraday: false }).ok).toBe(false)
    expect(availability(defaultInstance('vwap'), bars, { intraday: true }).ok).toBe(true)
  })
  it('整段无量：OBV、VOL 不画并提示「该标的无成交量数据」，其他指标照常', () => {
    const noVol = bars.map(b => ({ ...b, v: 0 }))
    expect(availability(defaultInstance('obv'), noVol, { intraday: false })).toEqual({ ok: false, reason: '该标的无成交量数据' })
    expect(availability(defaultInstance('vol'), noVol, { intraday: false })).toEqual({ ok: false, reason: '该标的无成交量数据' })
    expect(availability(defaultInstance('rsi'), noVol, { intraday: false }).ok).toBe(true)
  })
})
