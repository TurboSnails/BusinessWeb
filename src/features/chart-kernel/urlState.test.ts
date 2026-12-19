import { describe, expect, it } from 'vitest'
import { parseCmp, parseInd, rangeStartIndex, serializeInd } from './urlState'

describe('ind 参数', () => {
  it('解析分享链接 ma:5,20~boll:20,2~rsi:6', () => {
    const r = parseInd('ma:5,20~boll:20,2~rsi:6')
    expect(r.instances).toEqual([
      { key: 'sma', params: { periods: [5, 20] } },
      { key: 'boll', params: { n: 20, k: 2 } },
      { key: 'rsi', params: { n: 6 } },
    ])
    expect(r.notes).toEqual([])
  })

  it('只写键时用默认参数', () => {
    expect(parseInd('macd~vol').instances).toEqual([
      { key: 'macd', params: { fast: 12, slow: 26, signal: 9 } },
      { key: 'vol', params: {} },
    ])
  })

  it('rsi:0 夹到下限并给出提示；未知键丢弃并提示', () => {
    const r = parseInd('rsi:0~zzz:1')
    expect(r.instances).toEqual([{ key: 'rsi', params: { n: 2 } }])
    expect(r.notes.join('；')).toMatch(/RSI 参数 n 0 超出范围 2～100，已调整为 2/)
    expect(r.notes.join('；')).toMatch(/未知指标 zzz/)
  })

  it('同一键出现两次时后一个覆盖前一个（均线组不能拆成两个实例）', () => {
    expect(parseInd('ma:5~ma:10,20').instances).toEqual([{ key: 'sma', params: { periods: [10, 20] } }])
  })

  it('均线组网址往返：ma:5,10,20,60~vol~macd 是 1 个主图实例、4 条线', () => {
    const raw = 'ma:5,10,20,60~vol~macd'
    const r = parseInd(raw)
    expect(r.instances[0]).toEqual({ key: 'sma', params: { periods: [5, 10, 20, 60] } })
    expect(serializeInd(r.instances)).toBe(raw)
    expect(parseInd(serializeInd(r.instances)).instances).toEqual(r.instances)
  })

  it('非默认参数写出位置参数', () => {
    expect(serializeInd([{ key: 'kdj', params: { n: 14, m1: 3, m2: 3 } }, { key: 'ema', params: { periods: [12, 26] } }]))
      .toBe('kdj:14,3,3~ema:12,26')
  })
})

describe('cmp 参数', () => {
  it('去重、去掉主标的、最多 3 个', () => {
    expect(parseCmp('SPY,QQQ,SPY,NVDA,IWM,DIA', 'nvda')).toEqual(['SPY', 'QQQ', 'IWM'])
    expect(parseCmp(null)).toEqual([])
    expect(parseCmp(' , ')).toEqual([])
  })
})

describe('区间预设', () => {
  const day = 86400
  const times = Array.from({ length: 800 }, (_, i) => 1600000000 + i * day)
  it('只在已加载的 K 线里找起点；不够长时从 0 开始', () => {
    expect(rangeStartIndex(times, 'max')).toBe(0)
    expect(rangeStartIndex(times, '3m')).toBe(799 - 92)
    expect(rangeStartIndex(times, '1y')).toBe(799 - 366)
    expect(rangeStartIndex(times, '5y')).toBe(0)
    expect(rangeStartIndex([], '1y')).toBe(0)
  })
})
