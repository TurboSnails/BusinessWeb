import { describe, expect, it } from 'vitest'
import {
  benchmarkReadout,
  concentration,
  concentrationReadout,
  correlationCalendar,
  correlationCheck,
  dailyReturns,
  holdingsOverlap,
  issuerKey,
  parseEtfHoldings,
  pearson,
  type DiversifyPosition,
  type EtfHoldings,
} from './diversification'
import type { PriceSeries } from './modelPortfolio'

// 全部是虚构代码与权重（ZZ 开头），不是任何人的真实持仓
const ETF: EtfHoldings = {
  symbol: 'QQQ',
  asOf: '2026-11-27',
  count: 100,
  top: [
    { ticker: 'ZZAA', name: 'ZZ Alpha', weight: 0.1 },
    { ticker: 'ZZBB', name: 'ZZ Beta', weight: 0.05 },
    { ticker: 'ZZCC', name: 'ZZ Gamma', weight: 0.03 },
    { ticker: 'GOOGL', name: 'Class A', weight: 0.02 },
    { ticker: 'GOOG', name: 'Class C', weight: 0.02 },
  ],
}
const pos = (id: string, symbol: string | null, weight: number, cash = false): DiversifyPosition => ({ id, label: id, symbol, weight, cash })

describe('issuerKey', () => {
  it('大写、点号换短横线、类别股合并', () => {
    expect(issuerKey(' brk.b ')).toBe('BRK-B')
    expect(issuerKey('BRK-A')).toBe('BRK-B')
    expect(issuerKey('GOOG')).toBe('GOOGL')
    expect(issuerKey('zzaa')).toBe('ZZAA')
  })
})

describe('parseEtfHoldings', () => {
  it('取每只基金的前 N 大与截至日；结构不对的跳过', () => {
    const out = parseEtfHoldings({
      holdings: {
        QQQ: { count: 100, asOf: '2026-11-27', top: [{ ticker: 'ZZAA', name: 'A', weight: 0.1 }, { ticker: 'BAD', weight: 'x' }] },
        XLK: null,
        SMH: { top: [] },
      },
    })
    expect(Object.keys(out)).toEqual(['QQQ'])
    expect(out.QQQ).toEqual({ symbol: 'QQQ', asOf: '2026-11-27', count: 100, top: [{ ticker: 'ZZAA', name: 'A', weight: 0.1 }] })
    expect(parseEtfHoldings(null)).toEqual({})
  })
})

describe('holdingsOverlap', () => {
  it('Σ min(我的权重, 基金权重)；现金和没有代码的算不重合（手算）', () => {
    const r = holdingsOverlap([pos('a', 'ZZAA', 0.4), pos('b', 'ZZBB', 0.02), pos('x', 'ZZXX', 0.3), pos('h', null, 0.08), pos('c', null, 0.2, true)], 'QQQ', ETF)
    // min(0.4, 0.1) + min(0.02, 0.05) = 0.12
    expect(r.overlap).toBeCloseTo(0.12, 12)
    expect(r.parts.map(p => [p.key, +p.overlap.toFixed(6)])).toEqual([
      ['ZZAA', 0.1],
      ['ZZBB', 0.02],
    ])
    expect(r.listedCount).toBe(5)
    expect(r.totalCount).toBe(100)
    expect(r.listedWeight).toBeCloseTo(0.22, 12)
    expect(r.asOf).toBe('2026-11-27')
  })

  it('谷歌两类股合并：基金里 GOOGL 2% + GOOG 2% = 4%，我持 GOOG 10% 重合 4%', () => {
    const r = holdingsOverlap([pos('g', 'GOOG', 0.1)], 'QQQ', ETF)
    expect(r.overlap).toBeCloseTo(0.04, 12)
    expect(r.parts[0].key).toBe('GOOGL')
  })

  it('持有跟踪同一指数的基金按全部重合：100% QQQM → 100%；50% QQQ + 50% 不相干 → 50%', () => {
    expect(holdingsOverlap([pos('q', 'QQQM', 1)], 'QQQ', ETF).overlap).toBeCloseTo(1, 12)
    const half = holdingsOverlap([pos('q', 'QQQ', 0.5), pos('x', 'ZZXX', 0.5)], 'QQQ', ETF)
    expect(half.overlap).toBeCloseTo(0.5, 12)
    expect(half.sameFund).toBe(0.5)
    // 再加一只和 QQQ 前几大相同的股票：基金权重已被 QQQ 本身用满一半，ZZAA 只能再重合 0.1 − 0.05 = 0.05
    const more = holdingsOverlap([pos('q', 'QQQ', 0.5), pos('a', 'ZZAA', 0.5)], 'QQQ', ETF)
    expect(more.overlap).toBeCloseTo(0.55, 12)
  })

  it('其他 ETF 按它的前 N 大穿透（XLK 风格的虚构基金）', () => {
    const sector: EtfHoldings = { symbol: 'ZZETF', asOf: '2026-11-27', count: 60, top: [{ ticker: 'ZZAA', name: 'A', weight: 0.5 }, { ticker: 'ZZYY', name: 'Y', weight: 0.2 }] }
    const r = holdingsOverlap([pos('e', 'ZZETF', 0.4), pos('a', 'ZZAA', 0.05)], 'QQQ', ETF, { ZZETF: sector })
    // 我在 ZZAA 上的权重 = 0.4 × 0.5 + 0.05 = 0.25，基金 0.1 → 重合 0.1
    expect(r.overlap).toBeCloseTo(0.1, 12)
    expect(r.lookedThrough).toEqual(['ZZETF'])
    expect(r.parts[0].mine).toBeCloseTo(0.25, 12)
    expect(r.parts[0].via).toEqual(['ZZETF'])
  })
})

describe('concentration', () => {
  it('不含现金重新归一；等效持仓数 = 1 / Σw²；同代码合并', () => {
    const c = concentration([pos('a', 'ZZAA', 0.3), pos('a2', 'zzaa', 0.1), pos('b', 'ZZBB', 0.2), pos('c', 'ZZCC', 0.2), pos('cash', null, 0.2, true)])!
    // 非现金合计 0.8 → ZZAA 0.5、ZZBB 0.25、ZZCC 0.25；Σw² = 0.375 → 2.667
    expect(c.count).toBe(3)
    expect(c.top1).toBeCloseTo(0.5, 12)
    expect(c.top3).toBeCloseTo(1, 12)
    expect(c.top5).toBeCloseTo(1, 12)
    expect(c.effectiveN).toBeCloseTo(1 / 0.375, 12)
    expect(c.ranked[0].key).toBe('ZZAA')
  })

  it('等权 4 条 → 等效 4 只；全是现金 → null', () => {
    expect(concentration(['a', 'b', 'c', 'd'].map(k => pos(k, `ZZ${k}`, 0.25)))!.effectiveN).toBeCloseTo(4, 12)
    expect(concentration([pos('cash', null, 1, true)])).toBeNull()
  })

  it('白话读数', () => {
    const c = concentration([pos('a', 'ZZAA', 0.4), pos('b', 'ZZBB', 0.3), pos('c', 'ZZCC', 0.2), pos('d', 'ZZDD', 0.1)])!
    expect(concentrationReadout(c, { label: '科技', share: 0.7 })).toBe(
      '4 条持仓（不含现金）按权重算相当于 3.3 只等权持仓，最大一条占 40%，前 3 条合计 90%；最大的主题「科技」占研究持仓 70%。',
    )
  })
})

// ---------------------------------------------------------------- 相关性

const day = (i: number): string => new Date(Date.UTC(2025, 0, 6) + i * 86400000).toISOString().slice(0, 10)
const isWeekday = (d: string): boolean => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay()
  return w !== 0 && w !== 6
}
/** 由日收益生成价格序列 */
const fromReturns = (dates: string[], rets: number[]): PriceSeries => {
  const adjClose = [100]
  for (const r of rets) adjClose.push(adjClose[adjClose.length - 1] * (1 + r))
  return { dates, adjClose: adjClose.slice(0, dates.length) }
}
// 伪随机但确定的日收益
const noise = (seed: number, n: number): number[] => {
  let s = seed
  return Array.from({ length: n }, () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return (s / 2147483648 - 0.5) * 0.04
  })
}

describe('dailyReturns / pearson', () => {
  it('缺价的日子为 null；完全同步 = 1，完全反向 = −1，数据不够为 null', () => {
    expect(dailyReturns([100, 110, null, 99, 99])).toEqual([0.10000000000000009, null, null, 0])
    const a = noise(1, 200)
    expect(pearson(a, a)!.r).toBeCloseTo(1, 12)
    expect(pearson(a, a.map(x => -x))!.r).toBeCloseTo(-1, 12)
    expect(pearson(a.slice(0, 50), a.slice(0, 50))).toBeNull()
    expect(pearson(a, a.map(() => 0))).toBeNull()
  })
})

describe('correlationCheck', () => {
  // 自然日 400 天，其中工作日作为美股交易日
  const all = Array.from({ length: 400 }, (_, i) => day(i))
  const trading = all.filter(isWeekday)
  const base = noise(7, trading.length)
  const QQQ = fromReturns(trading, [0, ...base.slice(1)])
  const SPY = fromReturns(trading, [0, ...base.slice(1).map(x => x * 0.5)])
  const SAME = fromReturns(trading, [0, ...base.slice(1).map(x => x * 2)])
  const INDEP = fromReturns(trading, [0, ...noise(99, trading.length).slice(1)])

  it('日历 = 两只基准都有价的交易日，取最近 window + 1 天', () => {
    const cal = correlationCalendar({ QQQ, SPY }, [], 252)!
    expect(cal).toHaveLength(253)
    expect(cal[cal.length - 1]).toBe(trading[trading.length - 1])
    expect(correlationCalendar({ QQQ }, [])).toBeNull()
  })

  it('7 天序列（如 BTC-USD）对齐到交易日：周一的收益 = 周一收盘 / 上周五收盘 − 1，周末的价不单独算', () => {
    // 加密序列：每个自然日都有价；构造成「工作日价格 = QQQ 价格」，周末价随便乱跳
    const qByDate = new Map(trading.map((d, i) => [d, QQQ.adjClose[i]]))
    let lastQ = 100
    const btcClose = all.map((d, i) => {
      const q = qByDate.get(d)
      if (q !== undefined) {
        lastQ = q
        return q
      }
      return lastQ * (i % 2 ? 1.3 : 0.7)
    })
    const BTC: PriceSeries = { dates: all, adjClose: btcClose }
    const r = correlationCheck([pos('btc', 'BTC-USD', 0.5), pos('same', 'SAME', 0.5)], { QQQ, SPY, 'BTC-USD': BTC, SAME })
    if (r.state !== 'ok') throw new Error(r.state)
    // 对齐后 BTC 的交易日收益与 QQQ 完全一样 → 相关 1；周末乱跳的价没有混进来
    expect(r.included.map(p => p.symbol)).toEqual(['BTC-USD', 'SAME'])
    expect(r.portfolio.QQQ).toBeCloseTo(1, 6)
    expect(r.avgPairwise).toBeCloseTo(1, 6)
    expect(r.pairs).toBe(1)
  })

  it('同步的持仓相关高、独立的低；没有价格的列为暂无并算覆盖比例', () => {
    const r = correlationCheck([pos('s', 'SAME', 0.3), pos('i', 'INDEP', 0.3), pos('n', 'ZZNONE', 0.2), pos('c', null, 0.2, true)], { QQQ, SPY, SAME, INDEP })
    if (r.state !== 'ok') throw new Error(r.state)
    expect(r.missing).toEqual(['n'])
    expect(r.coveredWeight).toBeCloseTo(0.75, 12)
    expect(Math.abs(r.avgPairwise!)).toBeLessThan(0.3)
    // 组合 = 一半同步 + 一半独立 → 和 QQQ 相关明显为正但小于 1；SPY 是 QQQ 的缩放 → 相关系数相同
    expect(r.portfolio.QQQ!).toBeGreaterThan(0.5)
    expect(r.portfolio.QQQ!).toBeLessThan(0.95)
    expect(r.portfolio.SPY!).toBeCloseTo(r.portfolio.QQQ!, 9)
  })

  it('数据太短（新上市）不计入；没有基准价格返回 no-benchmark', () => {
    const late = fromReturns(trading.slice(-60), noise(3, 60))
    const r = correlationCheck([pos('l', 'LATE', 0.5), pos('s', 'SAME', 0.5)], { QQQ, SPY, LATE: late, SAME })
    if (r.state !== 'ok') throw new Error(r.state)
    expect(r.missing).toEqual(['l'])
    expect(r.avgPairwise).toBeNull()
    expect(correlationCheck([pos('s', 'SAME', 1)], { SAME }).state).toBe('no-benchmark')
  })
})

describe('benchmarkReadout', () => {
  it('重合与相关都有 / 缺一项时写「暂无」', () => {
    const o = holdingsOverlap([pos('a', 'ZZAA', 0.5)], 'QQQ', ETF)
    expect(benchmarkReadout('QQQ', o, 0.82)).toBe('和 QQQ 的持仓重合约 10%，近一年日涨跌和 QQQ 的相关系数 0.82，说明只有一小部分仓位和它是同一批股票；大多数日子和它同涨同跌。')
    expect(benchmarkReadout('SPY', null, null)).toBe('和 SPY 的持仓重合暂无，近一年日涨跌的相关系数暂无。')
  })
})

describe('parseEtfHoldings 全部持仓', () => {
  it('有 all（[代码, 权重]）就用全部，名称取前 N 大里的；all 不比前 N 大多时仍用前 N 大', () => {
    const body = {
      holdings: {
        QQQ: { asOf: '2026-11-27', count: 3, top: [{ ticker: 'AAPL', name: 'Apple Inc', weight: 0.5 }], all: [['AAPL', 0.5], ['MSFT', 0.3], ['TINY', 0.000004], ['BAD', -1]] },
        XLK: { asOf: '2026-11-27', count: 2, top: [{ ticker: 'NVDA', name: 'NVIDIA', weight: 0.2 }, { ticker: 'AAPL', name: 'Apple', weight: 0.1 }], all: [['NVDA', 0.2]] },
      },
    }
    const out = parseEtfHoldings(body)
    expect(out.QQQ.top.map(h => [h.ticker, h.name])).toEqual([['AAPL', 'Apple Inc'], ['MSFT', 'MSFT'], ['TINY', 'TINY']])
    expect(out.QQQ.count).toBe(3)
    expect(out.XLK.top.map(h => h.ticker)).toEqual(['NVDA', 'AAPL'])
  })

  it('线上文件里 QQQ、SPY 带全部持仓，权重合计接近 100%', async () => {
    const { readFileSync } = await import('node:fs')
    const out = parseEtfHoldings(JSON.parse(readFileSync('public/data/tech-etf-compare.json', 'utf8')))
    for (const sym of ['QQQ', 'SPY']) {
      expect(out[sym].top.length).toBe(out[sym].count)
      expect(out[sym].top.reduce((a, h) => a + h.weight, 0)).toBeGreaterThan(0.99)
    }
  })
})

describe('穿透覆盖提示', () => {
  const part: EtfHoldings = { symbol: 'ZZETF', asOf: '2026-10-31', count: 60, top: [{ ticker: 'ZZAA', name: 'A', weight: 0.5 }, { ticker: 'ZZYY', name: 'Y', weight: 0.2 }] }
  const full: EtfHoldings = { symbol: 'ZZFULL', asOf: '2026-11-27', count: 2, top: [{ ticker: 'ZZAA', name: 'A', weight: 0.6 }, { ticker: 'ZZBB', name: 'B', weight: 0.4 }] }

  it('部分穿透：同代码多条合并，覆盖 2/60 只、合计 70%，未展开 = 0.4 × 0.3 = 12%（手算）；跨期标记', () => {
    const r = holdingsOverlap([pos('e1', 'ZZETF', 0.25), pos('e2', 'zzetf', 0.15), pos('c', null, 0.2, true)], 'QQQ', ETF, { ZZETF: part })
    expect(r.coverage).toHaveLength(1)
    const c = r.coverage[0]
    expect(c).toMatchObject({ symbol: 'ZZETF', asOf: '2026-10-31', listedCount: 2, totalCount: 60, partial: true, differentDate: true })
    expect(c.heldWeight).toBeCloseTo(0.4, 12)
    expect(c.coveredWeight).toBeCloseTo(0.7, 12)
    expect(c.unexpandedWeight).toBeCloseTo(0.12, 12)
    expect(r.unexpanded).toBeCloseTo(0.12, 12)
    expect(r.partial).toBe(true)
    // 原数值不变：ZZAA 我 0.4×0.5 = 0.2，基金 0.1 → 重合 0.1
    expect(r.overlap).toBeCloseTo(0.1, 12)
  })

  it('全部持仓、同日：未展开 0、不算部分；现金不进覆盖；两只基金各一条', () => {
    const r = holdingsOverlap([pos('f', 'ZZFULL', 0.5), pos('e', 'ZZETF', 0.1), pos('c', null, 0.4, true)], 'QQQ', ETF, { ZZFULL: { ...full, asOf: ETF.asOf }, ZZETF: part })
    const f = r.coverage.find(x => x.symbol === 'ZZFULL')!
    expect(f).toMatchObject({ partial: false, unexpandedWeight: 0, differentDate: false })
    expect(r.unexpanded).toBeCloseTo(0.1 * 0.3, 12)
    expect(r.coverage.map(x => x.symbol)).toEqual(['ZZFULL', 'ZZETF'])
  })

  it('无数据：持有的代码不在基金数据里，不当成基金，没有覆盖提示', () => {
    const r = holdingsOverlap([pos('x', 'ZZUNKNOWN', 0.5), pos('c', null, 0.5, true)], 'QQQ', ETF, {})
    expect(r.coverage).toEqual([])
    expect(r.partial).toBe(false)
    expect(r.unexpanded).toBe(0)
  })

  it('日期未知不作断言：differentDate 为 null，并带出基准日期', () => {
    const r = holdingsOverlap([pos('e', 'ZZETF', 0.4)], 'QQQ', { ...ETF, asOf: null }, { ZZETF: part })
    expect(r.coverage[0].differentDate).toBeNull()
    expect(r.coverage[0].benchmarkAsOf).toBeNull()
    const r2 = holdingsOverlap([pos('e', 'ZZETF', 0.4)], 'QQQ', ETF, { ZZETF: part })
    expect(r2.coverage[0].benchmarkAsOf).toBe('2026-11-27')
  })

  it('同指数代理不进覆盖（QQQM 按和 QQQ 全部重合），原数值不变', () => {
    const r = holdingsOverlap([pos('q', 'QQQM', 1)], 'QQQ', ETF, { QQQM: part })
    expect(r.coverage).toEqual([])
    expect(r.overlap).toBeCloseTo(1, 12)
  })

  it('读数：部分穿透说「已知重合至少」，不说几乎没有相同', () => {
    const r = holdingsOverlap([pos('e', 'ZZETF', 0.4)], 'QQQ', ETF, { ZZETF: { ...part, top: [{ ticker: 'ZZYY', name: 'Y', weight: 0.2 }] } })
    const t = benchmarkReadout('QQQ', r, null)
    expect(t).toContain('已知重合至少约 0%')
    expect(t).toContain('未展开部分尚无法判断')
  })
})
