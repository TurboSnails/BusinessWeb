import { describe, expect, it } from 'vitest'
import { buildNarrative, changeGroup, headline, quarterCounts, shortIssuer } from './narrative'
import type { HoldingRow, MasterEntry } from './types'

function row(ticker: string, value: number, extra: Partial<HoldingRow> = {}): HoldingRow {
  return {
    key: ticker, cusip: `${ticker}000`, issuer: `${ticker} Inc`, ticker, exchCode: 'US',
    value, weight: 0, shares: 100, options: [], prevOptions: [], compared: true,
    action: 'hold', sharesChangePct: 0, quartersHeld: 4, sector: '信息技术',
    ...extra,
  }
}

function master(holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry {
  const total = holdings.filter(h => h.shares > 0).reduce((s, h) => s + h.value, 0)
  return {
    slug: 'x', name: '某人', group: 'macro', filer: 'X LP', cik: '1', status: 'ok',
    period: '2026-09-30', filedAt: '2026-11-16', accession: null, edgarUrl: null,
    nextPeriod: '2026-12-31', nextDeadline: '2027-02-16', totalValue: total,
    holdings: holdings.map(h => ({ ...h, weight: h.shares > 0 ? h.value / total : 0 })),
    exits: [],
    ...extra,
  }
}

const base = [
  row('NTRA', 315, { issuer: 'Natera Inc', sector: '医疗保健' }),
  row('STX', 76, { action: 'add', sharesChangePct: 180, options: [{ putCall: 'Call', value: 90 }] }),
  row('FOXA', 55, { action: 'add', sharesChangePct: 30, sector: '通信服务' }),
  row('AMZN', 46, { action: 'add', sharesChangePct: 42.7, options: [{ putCall: 'Call', value: 114 }], prevOptions: [{ putCall: 'Call', value: 109 }] }),
  row('INSM', 30, { action: 'trim', sharesChangePct: -23.3, sector: '医疗保健', options: [{ putCall: 'Call', value: 63 }], prevOptions: [{ putCall: 'Call', value: 144 }] }),
  row('TSM', 4, { action: 'trim', sharesChangePct: -94 }),
  row('NEM', 11, { action: 'new', sharesChangePct: null, issuer: 'Newmont Corp', sector: '材料' }),
  row('B', 10, { action: 'new', sharesChangePct: null, issuer: 'Barrick Mng Corp', sector: '材料' }),
  row('AEM', 10, { action: 'new', sharesChangePct: null, issuer: 'Agnico Eagle Mines Ltd', sector: '材料' }),
  row('SGI', 15, { action: 'new', sharesChangePct: null, sector: '可选消费' }),
  row('U', 39),
]

describe('buildNarrative', () => {
  it('覆盖最大一笔与集中度、新进按主题归纳、清仓点名、加减仓最多、期权方向，并合并到 5 句', () => {
    const m = master(base, {
      exits: [
        { key: 'a', issuer: 'Alphabet Inc', ticker: 'GOOGL', prevWeight: 0.028 },
        { key: 'b', issuer: 'United Airlines', ticker: 'UAL', prevWeight: 0.025 },
        { key: 'c', issuer: 'Small Co', ticker: 'SML', prevWeight: 0.001 },
        { key: 'd', issuer: 'Sandisk', ticker: 'SNDK', prevWeight: 0.018 },
      ],
    })
    const s = buildNarrative(m)
    expect(s).toEqual([
      '最重的一笔是 NTRA（Natera），占股票仓位的 51.6%；前 5 大合计 86.9%，几乎全压在这几只上。',
      '这一季新进 4 家，合计占 7.5%，最大一笔是 SGI（2.5%）；按行业看，金矿 3 家（NEM、B、AEM）。',
      '清仓 4 家，上季占比最大的是 GOOGL（2.8%）、UAL（2.5%）、SNDK（1.8%）。',
      '加仓 3 家、减仓 2 家、2 家基本没动；买得最多的是 STX，股数多了 180%，现在占 12.4%；卖得最多的是 TSM，股数少了 94%，还剩 0.7%。',
      '期权方面（只和本季仍在表里的公司比），看涨期权名义值从上季的 253 美元加到 267 美元。',
    ])
    // 再加一句提醒就超过 5 句：新进与清仓合成一句
    const merged = buildNarrative({ ...m, confidentialOmitted: true })
    expect(merged).toHaveLength(5)
    expect(merged[1]).toBe('这一季新进 4 家，合计占 7.5%，最大一笔是 SGI（2.5%）；按行业看，金矿 3 家（NEM、B、AEM）；清仓 4 家，上季占比最大的是 GOOGL（2.8%）、UAL（2.5%）、SNDK（1.8%）。')
    expect(merged[4]).toBe('提醒一句：公开表有保密省略，没列出来的不一定是卖掉了。')
    const text = s.join('')
    for (const vague of ['显著', '大幅', '明显']) expect(text).not.toContain(vague)
  })

  it('核验失败与保密省略写进最后一句', () => {
    const s = buildNarrative(master([row('AAPL', 50), row('KO', 50)], { checkStatus: 'failed', confidentialOmitted: true }))
    expect(s[s.length - 1]).toBe('提醒一句：这次没能从 EDGAR 核验，上面用的是上次抓到的数据；公开表有保密省略，没列出来的不一定是卖掉了。')
    expect(s.length).toBeGreaterThanOrEqual(3)
    expect(s.length).toBeLessThanOrEqual(5)
  })

  it('没有上季可比时直说，不编造加减仓；不足 3 句补钱最多的行业', () => {
    const s = buildNarrative(master([row('AAPL', 60, { compared: false }), row('XOM', 40, { compared: false, sector: '能源' })]))
    expect(s).toEqual([
      '最重的一笔是 AAPL（AAPL），占股票仓位的 60.0%；一共只有 2 只，全都在这里。',
      '按行业看，钱最多的是信息技术，占 60.0%。',
      '这是本站拿到的第一期申报，没有上季可比，看不出这一季买了什么、卖了什么。',
    ])
  })

  it('期权：新开、全部平掉、看跌方向；没有上季数据时只报现值', () => {
    const opened = buildNarrative(master([row('A', 50, { options: [{ putCall: 'Put', value: 2e8 }] }), row('B', 50)]))
    expect(opened.join('')).toContain('期权方面，新开了看跌期权，名义值 2.0 亿美元。')
    const closed = buildNarrative(master([row('A', 50, { prevOptions: [{ putCall: 'Call', value: 3e7 }] }), row('B', 50)]))
    expect(closed.join('')).toContain('看涨期权全部平掉了（上季名义值 3,000 万美元）')
    const unknown = buildNarrative(master([row('A', 50, { prevOptions: undefined, options: [{ putCall: 'Call', value: 5e6 }] }), row('B', 50, { prevOptions: undefined })]))
    expect(unknown.join('')).toContain('另外持有期权（名义值）看涨 500 万美元，没有上季数据可比。')
  })

  it('没有新进、没有清仓、几乎清仓时用口语', () => {
    const s = buildNarrative(master([row('A', 90), row('B', 10, { action: 'trim', sharesChangePct: -99.8 })]))
    const text = s.join('')
    expect(text).toContain('这一季没有新买入任何一家。')
    expect(text).toContain('上季的持仓一家都没清掉。')
    expect(text).toContain('卖得最多的是 B，几乎全卖了，只剩 10.0%')
  })

  it('清股票但仍留期权时不写成清仓', () => {
    const s = buildNarrative(master(
      [
        row('A', 90),
        row('TXN', 0, { key: '882508', shares: 0, options: [{ putCall: 'Call', value: 3e7 }, { putCall: 'Put', value: 6e6 }] }),
      ],
      { exits: [{ key: '882508', issuer: 'Texas Instruments', ticker: 'TXN', prevWeight: 0.003 }] },
    ))
    const text = s.join('')
    expect(text).toContain('TXN 的股票已清，但仍留期权或可转债')
    expect(text).not.toContain('清仓了 1 家')
    expect(text).not.toContain('清仓 1 家')
  })

  it('上季有期权、本季未再列出：点名但不称全部平仓；保密时不写', () => {
    const holdings = [
      row('A', 90),
      row('IWM', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 99_149_000 }] }),
      row('SPY', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 67_209_000 }] }),
      row('META', 0, { shares: 0, prevOptions: [{ putCall: 'Call', value: 28_165_000 }] }),
    ]
    const text = buildNarrative(master(holdings)).join('')
    expect(text).toContain('另有 3 家上季有期权、本季未再列出（如 IWM、SPY、META）')
    expect(text).not.toMatch(/全部平仓|已全部平|平掉期权/)
    const confidential = buildNarrative(master(holdings, { confidentialOmitted: true })).join('')
    expect(confidential).not.toContain('本季未再列出')
  })

  it('分散的组合写只数；没有股票时返回空', () => {
    const many = Array.from({ length: 40 }, (_, i) => row(`T${i}`, 10))
    expect(buildNarrative(master(many))[0]).toContain('前 5 大合计 12.5%，一共 40 只，撒得很开。')
    expect(buildNarrative(master([row('Q', 0, { shares: 0, options: [{ putCall: 'Put', value: 1 }] })]))).toEqual([])
  })

  it('调用方可传入归组函数（如 ETF 单列）', () => {
    const s = buildNarrative(master([
      row('A', 50),
      row('SPY', 5, { action: 'new', sharesChangePct: null }),
      row('QQQ', 4, { action: 'new', sharesChangePct: null }),
    ]), r => (r.ticker === 'SPY' || r.ticker === 'QQQ' ? '指数 ETF' : '信息技术'))
    expect(s.join('')).toContain('两家都属于指数 ETF（SPY、QQQ）')
  })
})

describe('changeGroup / shortIssuer', () => {
  it('材料里的金矿、医疗里的生物科技单列，其余用传入的行业', () => {
    expect(changeGroup({ issuer: 'Newmont Corp', sector: '材料' }, '材料')).toBe('金矿')
    expect(changeGroup({ issuer: 'Cogent Biosciences Inc', sector: '医疗保健' }, '医疗保健')).toBe('生物科技')
    expect(changeGroup({ issuer: 'Humana Inc', sector: '医疗保健' }, '医疗保健')).toBe('医疗保健')
    expect(changeGroup({ issuer: 'Gold Fields', sector: undefined }, '其他 ETF 与基金')).toBe('其他 ETF 与基金')
  })

  it('去掉公司名尾巴', () => {
    expect(shortIssuer('Natera Inc')).toBe('Natera')
    expect(shortIssuer('MASTERCARD INCORPORATED')).toBe('MASTERCARD')
    expect(shortIssuer('Electronic Arts Inc - US')).toBe('Electronic Arts')
    expect(shortIssuer('Inc')).toBe('Inc')
  })
})

describe('headline', () => {
  const m = (holdings: HoldingRow[], extra: Partial<MasterEntry> = {}): MasterEntry => master(holdings, extra)
  const exits = (n: number): MasterEntry['exits'] => Array.from({ length: n }, (_, i) => ({ key: `E${i}`, issuer: `E${i}`, ticker: `E${i}`, prevWeight: 0.01 }))

  it('重仓写「x% 押在」，换手大时只写新进与清仓家数', () => {
    expect(headline(m(base, { exits: exits(43) }))).toBe('51.6% 押在 NTRA；新进 4 家、清仓 43 家')
  })

  it('换手少时补加减仓；没有新进清仓时直说', () => {
    expect(headline(m([row('A', 60), row('B', 30, { action: 'new', sharesChangePct: null }), row('C', 10, { action: 'add', sharesChangePct: 20 })])))
      .toBe('60.0% 押在 A；新进 1 家，加仓 1 家')
    expect(headline(m([row('A', 60), row('B', 30, { action: 'trim', sharesChangePct: -20 }), row('C', 10)])))
      .toBe('60.0% 押在 A；没有新进也没有清仓，减仓 1 家')
    expect(headline(m([row('A', 60), row('B', 40)]))).toBe('60.0% 押在 A；这一季股数几乎没动')
  })

  it('分散组合写只数，中等集中写前 5 大', () => {
    const many = Array.from({ length: 60 }, (_, i) => row(`T${i}`, i === 0 ? 20 : 10))
    expect(headline(m(many))).toBe('60 只撒得很开，最大的 T0 占 3.3%；这一季股数几乎没动')
    const mid = Array.from({ length: 20 }, (_, i) => row(`M${i}`, 20 - i))
    expect(headline(m(mid))).toBe('前 5 大占 42.9%，最大是 M0（9.5%）；这一季股数几乎没动')
  })

  it('保密省略时不写清仓数；没有上季可比、没有股票时', () => {
    expect(headline(m(base, { exits: exits(5), confidentialOmitted: true }))).toBe('51.6% 押在 NTRA；新进 4 家')
    expect(headline(m([row('A', 1, { compared: false })]))).toBe('100.0% 押在 A；没有上季可比')
    expect(headline(m([row('Q', 0, { shares: 0 })]))).toBeNull()
  })

  it('quarterCounts 只算有上季可比的股票行；清仓与仍有其他持仓分开', () => {
    expect(quarterCounts(m(base, { exits: exits(2) }))).toEqual({
      compared: 11, added: 4, adds: 3, trims: 2, holds: 2, exits: 2, sideLeft: 0,
    })
    const withSide = m(
      [...base, row('SIDE', 0, { key: 'SIDE', shares: 0, options: [{ putCall: 'Call', value: 1e6 }] })],
      { exits: [...exits(1), { key: 'SIDE', issuer: 'Side', ticker: 'SIDE', prevWeight: 0.02 }] },
    )
    expect(quarterCounts(withSide)).toMatchObject({ exits: 1, sideLeft: 1 })
    expect(headline(withSide)).toContain('股票已清，仍有期权等 1 家')
  })
})

describe('headline 边界', () => {
  it('50 只以上但前 5 大不低于 30% 时不算撒得很开；千位加逗号', () => {
    const conc = Array.from({ length: 50 }, (_, i) => row(`C${i}`, i < 5 ? 100 : 10))
    expect(headline(master(conc))).toMatch(/^前 5 大占 52\.6%，最大是 C0（10\.5%）/)
    const huge = Array.from({ length: 1200 }, (_, i) => row(`H${i}`, 1))
    expect(headline(master(huge))).toMatch(/^1,200 只撒得很开/)
  })
})
