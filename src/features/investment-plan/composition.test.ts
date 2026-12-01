import { describe, expect, it } from 'vitest'
import { assetClassOf, basisCounts, buildSlices, roundedPercents, valueRows, type PriceInfo } from './composition'
import { CASH_LABEL } from './tracking'
import type { Holding, ResearchPosition } from './types'
import type { VolReading } from './volatility'

// 虚构持仓与价格
const fx = { rate: '7.0', asOf: '2026-11-27', source: 'cfets-ccpr' as const }
const usdHolding = (shares: string | null, amount: string | null): Holding => ({ currency: 'USD', amount, cost: amount, shares, fx: amount ? fx : null })
const row = (over: Partial<ResearchPosition> & { id: string; label: string }): ResearchPosition => ({
  mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
  instrument: null,
  candidateRef: null,
  riskTags: [],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
  ...over,
})
const PRICES: Record<string, PriceInfo> = {
  ZZAA: { last: 100, name: '样例甲' },
  ZZBB: { last: 50, name: '样例乙' },
  ZZGLD: { last: 200, name: '样例黄金 ETF' },
  'BTC-USD': { last: 90000, name: '比特币（美元计价）' },
}
const VOL: Record<string, VolReading> = {
  ZZAA: { state: 'ok', vol: 0.2, tier: 'low', asOf: '2026-11-27', returns: 252 },
  ZZBB: { state: 'ok', vol: 0.6, tier: 'high', asOf: '2026-11-27', returns: 252 },
}
const RESEARCH: ResearchPosition[] = [
  row({ id: 'a', label: 'ZZAA 甲', instrument: { market: 'us', code: 'ZZAA' }, riskTags: ['成长', '稳健'], holding: usdHolding('400', '30000.00') }),
  row({ id: 'b', label: 'ZZBB 乙', instrument: { market: 'us', code: 'ZZBB' }, riskTags: ['成长'], holding: usdHolding('400', null) }),
  row({ id: 'g', label: 'ZZGLD', instrument: { market: 'us', code: 'ZZGLD' }, riskTags: ['防守'], holding: usdHolding('100', null) }),
  row({ id: 'c', label: 'BTC', riskTags: ['加密'], holding: usdHolding('0.1', null), exposure: { currency: 'OTHER', market: 'other', sector: '加密资产' } }),
  // 港股：没有价格，按人民币市值折美元
  row({
    id: 'h',
    label: '09999 港股样例',
    instrument: { market: 'hk', code: '09999' },
    riskTags: ['互联网'],
    mark: { value: { currency: 'CNY', amount: '7000.00' }, asOf: '2026-11-27', source: 'manual', verifiedAt: '2026-11-27T00:00:00.000Z' },
  }),
  row({ id: 'n', label: 'ZZNA 没金额', instrument: { market: 'us', code: 'ZZNA' }, riskTags: ['成长'] }),
  row({ id: 'cash', label: CASH_LABEL, riskTags: ['现金'], holding: usdHolding(null, '500.00') }),
]

describe('valueRows：金额口径依次为现价市值 → 记录的美元金额 → 人民币按汇率折算', () => {
  it('优先用份额 × 最新收盘价，没有价格才用记录金额；都没有的不计入', () => {
    const { rows, skipped } = valueRows(RESEARCH, PRICES, 7)
    const by = Object.fromEntries(rows.map(r => [r.id, r]))
    expect(by.a).toMatchObject({ usd: 40000, basis: 'market' })
    expect(by.b).toMatchObject({ usd: 20000, basis: 'market' })
    expect(by.c).toMatchObject({ usd: 9000, basis: 'market', symbol: 'BTC-USD' })
    expect(by.h).toMatchObject({ usd: 1000, basis: 'recorded' })
    expect(by.cash).toMatchObject({ usd: 500, cash: true, basis: 'recorded' })
    expect(skipped).toEqual(['ZZNA 没金额'])
    expect(basisCounts(rows)).toEqual({ market: 4, recorded: 2 })
    // 没有价格时退回记录的美元金额；没有汇率时人民币市值不计入
    const fallback = valueRows(RESEARCH, {}, null)
    expect(fallback.rows.find(r => r.id === 'a')).toMatchObject({ usd: 30000, basis: 'recorded' })
    expect(fallback.skipped).toEqual(['ZZBB 乙', 'ZZGLD', 'BTC', '09999 港股样例', 'ZZNA 没金额'])
  })
})

describe('buildSlices', () => {
  const { rows } = valueRows(RESEARCH, PRICES, 7)
  const total = 40000 + 20000 + 20000 + 9000 + 1000 + 500

  it('按主题：只取第一个主题，各片相加 100%；现金单列且排在最后', () => {
    const s = buildSlices('theme', rows, VOL, PRICES)
    expect(s.map(x => [x.label, x.usd])).toEqual([
      ['成长', 60000],
      ['防守', 20000],
      ['加密', 9000],
      ['互联网', 1000],
      ['现金', 500],
    ])
    expect(s.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 12)
    expect(s.reduce((a, x) => a + Number(x.pctText), 0)).toBeCloseTo(100, 9)
    expect(s[0].share).toBeCloseTo(60000 / total, 12)
    expect(s.find(x => x.label === '现金')!.tone).toBe('cash')
  })

  it('低于 2% 的至少两片并成「其他」（现金不并）', () => {
    const s = buildSlices('asset', rows, VOL, PRICES)
    // 港股 1000 / 90500 ≈ 1.1% 只有一片，不并
    expect(s.map(x => x.label)).toEqual(['美股个股', '商品或ETF', '加密', '港股', '现金'])
    const tiny = [...rows, ...valueRows([row({ id: 'z', label: '600000 A股样例', instrument: { market: 'cn', code: '600000' }, mark: { value: { currency: 'CNY', amount: '700.00' }, asOf: '2026-11-27', source: 'manual', verifiedAt: '2026-11-27T00:00:00.000Z' } })], {}, 7).rows]
    const merged = buildSlices('asset', tiny, VOL, PRICES)
    expect(merged.map(x => x.label)).toEqual(['美股个股', '商品或ETF', '加密', '现金', '其他'])
    expect(merged.find(x => x.label === '其他')).toMatchObject({ usd: 1100, members: ['港股', 'A股'] })
    expect(merged.reduce((a, x) => a + Number(x.pctText), 0)).toBeCloseTo(100, 9)
  })

  it('按波动档位：低 / 超高 / 暂无 / 现金', () => {
    const s = buildSlices('vol', rows, VOL, PRICES)
    expect(s.map(x => [x.label, x.usd])).toEqual([
      ['低', 40000],
      ['超高', 20000],
      ['暂无', 30000],
      ['现金', 500],
    ])
    expect(s.map(x => x.tone)).toEqual(['1', '6', 'none', 'cash'])
  })

  it('资产类型：ETF 按价格清单名称认；黄金白银、加密、港股、A股分开', () => {
    const v = (r: ResearchPosition) => ({ cash: false, row: r, symbol: r.instrument?.market === 'us' ? r.instrument.code : null })
    expect(assetClassOf(v(RESEARCH[2]), PRICES)).toBe('商品或ETF')
    expect(assetClassOf(v(RESEARCH[0]), PRICES)).toBe('美股个股')
    expect(assetClassOf(v(row({ id: 'x', label: '黄金', exposure: { currency: 'XAU', market: 'other', sector: null } })), PRICES)).toBe('商品或ETF')
    expect(assetClassOf(v(row({ id: 'y', label: '以太坊' })), PRICES)).toBe('加密')
  })

  it('一位小数百分比用最大余数法凑满 100.0', () => {
    expect(roundedPercents([1, 1, 1])).toEqual(['33.4', '33.3', '33.3'])
    expect(roundedPercents([0, 0])).toEqual(['0.0', '0.0'])
  })
})
