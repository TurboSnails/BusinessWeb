import { describe, expect, it } from 'vitest'
import { inferExposureFromName, resolveExposure, selectExposure, selectStress, stressInputs } from './exposure'
import { createEmptyPlan, type Allocation, type Exposure, type Mark, type ResearchPosition } from './types'

const NOW = '2026-11-14T12:00:00.000Z'
const none: Exposure = { currency: null, market: null, sector: null }
const mark = (amount: string | null, asOf: string | null = '2026-11-01'): Mark =>
  amount === null
    ? { value: null, asOf: null, source: 'manual', verifiedAt: null }
    : { value: { currency: 'CNY', amount }, asOf, source: asOf ? 'manual' : 'legacy', verifiedAt: asOf ? NOW : null }
const core = (label: string, amount: string | null, exposure: Exposure = none, riskTags: string[] = []): Allocation => ({
  id: `c-${label.length}-${amount ?? 'x'}`.replace(/[^a-z0-9-]/g, '-'),
  label,
  targetBps: null,
  relativeBandBps: null,
  mark: mark(amount),
  riskTags,
  exposure,
  holding: null,
})
const research = (label: string, amount: string | null, over: Partial<ResearchPosition> = {}): ResearchPosition => ({
  id: 'r-1',
  label,
  mark: mark(amount),
  instrument: null,
  candidateRef: null,
  riskTags: [],
  exposure: none,
  holding: null,
  ...over,
})
const plan = (c: Allocation[], r: ResearchPosition[] = []) => ({ ...createEmptyPlan(NOW, 'p'), core: c, research: r })

describe('inferExposureFromName', () => {
  it('常见类别名', () => {
    expect(inferExposureFromName('沪深300ETF')).toEqual({ currency: 'CNY', market: 'cn' })
    expect(inferExposureFromName('标普500')).toEqual({ currency: 'USD', market: 'us' })
    expect(inferExposureFromName('纳指100 QDII')).toEqual({ currency: 'USD', market: 'us' })
    expect(inferExposureFromName('恒生科技')).toEqual({ currency: 'HKD', market: 'hk' })
    expect(inferExposureFromName('黄金ETF')).toEqual({ currency: 'XAU', market: 'other' })
    expect(inferExposureFromName('短债')).toEqual({ currency: 'CNY', market: 'cn' })
  })
  it('美债不当成境内债券', () => {
    expect(inferExposureFromName('美债ETF')).toEqual({ currency: 'USD', market: 'us' })
  })
  it('认不出返回 null，不猜', () => {
    expect(inferExposureFromName('股票类')).toBeNull()
    expect(inferExposureFromName('')).toBeNull()
  })
})

describe('resolveExposure', () => {
  it('本人标注优先于交易地与名称；各维度分别取', () => {
    const r = resolveExposure({ label: '标普500', exposure: { currency: null, market: 'other', sector: null } })
    expect(r).toEqual({
      currency: 'USD',
      currencySource: 'name',
      market: 'other',
      marketSource: 'manual',
      sector: '宽基 / 未分行业',
      sectorSource: 'name',
    })
  })
  it('研究持仓按关联候选的交易地：纳指 / 非标普都算美股', () => {
    expect(resolveExposure({ label: '英伟达', exposure: none, instrument: null, candidateRef: { market: 'ndx', code: 'NVDA' } })).toMatchObject({
      currency: 'USD',
      market: 'us',
      currencySource: 'instrument',
    })
    expect(resolveExposure({ label: '腾讯', exposure: none, instrument: { market: 'hk', code: '00700' }, candidateRef: null })).toMatchObject({
      currency: 'HKD',
      market: 'hk',
    })
  })
})

describe('selectExposure', () => {
  it('按币种与市场分组，未标注单列，外币占比不含未标注', () => {
    const v = selectExposure(
      plan(
        [core('沪深300', '600.00'), core('标普500', '200.00'), core('股票类', '100.00')],
        [research('腾讯', '100.00', { candidateRef: { market: 'hk', code: '00700' } })],
      ),
    )
    expect(v.state).toBe('ok')
    if (v.state !== 'ok') return
    expect(v.totalFen).toBe(100000n)
    expect(v.byCurrency.map(b => [b.key, b.bps])).toEqual([
      ['CNY', 6000],
      ['USD', 2000],
      ['HKD', 1000],
      ['unknown', 1000],
    ])
    expect(v.byMarket.map(b => [b.key, b.bps])).toEqual([
      ['cn', 6000],
      ['hk', 1000],
      ['us', 2000],
      ['unknown', 1000],
    ])
    expect(v.foreignBps).toBe(3000)
    expect(v.inferred).toEqual(['沪深300', '标普500', '股票类', '腾讯'])
    expect(v.byCurrency.find(b => b.key === 'unknown')?.labels).toEqual(['股票类'])
    expect(v.bySector.map(b => [b.key, b.bps])).toEqual([
      ['宽基 / 未分行业', 9000],
      ['unknown', 1000],
    ])
  })

  it('行业本人标注优先；研究持仓可按公司索引补行业', () => {
    const lookup = new Map([['hk:00700', '资讯科技业']])
    const v = selectExposure(
      plan(
        [core('股票类', '100.00', { currency: 'CNY', market: 'cn', sector: '消费' })],
        [research('腾讯', '100.00', { candidateRef: { market: 'hk', code: '00700' } })],
      ),
      lookup,
    )
    expect(v.state).toBe('ok')
    if (v.state !== 'ok') return
    expect(v.bySector.map(b => [b.key, b.bps])).toEqual([
      ['消费', 5000],
      ['资讯科技业', 5000],
    ])
  })

  it('缺金额的行不计入并列出；全部缺金额时为 empty', () => {
    const v = selectExposure(plan([core('沪深300', '100.00'), core('标普500', null)]))
    expect(v.state === 'ok' && v.missingAmount).toEqual(['标普500'])
    expect(selectExposure(plan([core('标普500', null)])).state).toBe('empty')
  })

  it('只记合计的部分归入未标注并注明', () => {
    const doc = { ...plan([]), coreTotalOnly: mark('500.00') }
    const v = selectExposure(doc)
    expect(v.state === 'ok' && v.totalOnly).toEqual(['配置底仓合计'])
    expect(v.state === 'ok' && v.byCurrency.map(b => b.key)).toEqual(['unknown'])
  })

  it('旧页导入（无日期）标记 undated；有日期取最早', () => {
    const v = selectExposure(plan([{ ...core('沪深300', '1.00'), mark: mark('1.00', null) }]))
    expect(v.state === 'ok' && v.undated).toBe(true)
    const w = selectExposure(plan([core('沪深300', '1.00'), { ...core('标普500', '1.00'), mark: mark('1.00', '2026-10-01') }]))
    expect(w.state === 'ok' && w.asOf).toBe('2026-10-01')
  })
})

describe('stress', () => {
  it('名称对得上用原名；股票类按标注市场用宽基近似；研究持仓按交易地近似', () => {
    const doc = plan(
      [core('债券类', '500.00'), core('股票类', '300.00', { currency: 'CNY', market: 'cn', sector: null }), core('黄金类', '0.00')],
      [research('英伟达', '200.00', { candidateRef: { market: 'ndx', code: 'NVDA' } })],
    )
    const rows = stressInputs(doc)
    expect(rows.map(r => [r.name, r.proxy])).toEqual([
      ['债券类', null],
      ['股票类', 'A股宽基'],
      ['英伟达', '标普500'],
    ])
    const s = selectStress(doc)
    expect(s).not.toBeNull()
    expect(s!.proxied).toHaveLength(2)
    expect(s!.results.every(r => r.unmatched.length === 0)).toBe(true)
  })

  it('研究持仓有自己的价格就用自己的；不再算作全程近似', () => {
    const doc = plan([core('债券类', '500.00')], [research('英伟达', '500.00', { candidateRef: { market: 'ndx', code: 'NVDA' } })])
    const dates: string[] = []
    for (let t = Date.parse('2007-12-01'); t <= Date.parse('2023-01-31'); t += 86400000) dates.push(new Date(t).toISOString().slice(0, 10))
    const own = { dates, adjClose: dates.map((_, i) => 10 + i * 0.01) }
    const s = selectStress(doc, row => (row.label === '英伟达' ? own : null))!
    expect(s.proxied).toEqual([])
    for (const r of s.results) {
      expect(r.own).toEqual(['英伟达'])
      expect(r.proxied).toEqual([])
    }
    // 只有一只一路上涨的股票和债券：每个窗口股票都在涨
    expect(s.results.every(r => r.contributors.find(c => c.name === '英伟达')!.assetReturn > 0)).toBe(true)
  })

  it('没有金额时不给压力测试', () => {
    expect(selectStress(plan([core('股票类', null)]))).toBeNull()
  })
})
