import { describe, expect, it } from 'vitest'
import { datasetPayload } from '../../utils/datasetEnvelope'
import { threeMarketVotesFixture } from './threeMarketVotes.fixture'
import {
  buildMarketVotesView,
  monthLabel,
  parseThreeMarketVotes,
  shareFromVotes,
  voteState,
  type MarketReading,
  type ThreeMarketVotes,
  type Vote,
  type VoteKey,
} from './threeMarketVotes'

const fixture = (): ThreeMarketVotes => parseThreeMarketVotes(datasetPayload(threeMarketVotesFixture()))

const votes = (valuation: Vote, trend: Vote, liquidity: Vote, global: Vote): Record<VoteKey, Vote> =>
  ({ valuation, trend, liquidity, global })

describe('L-117 票数与仓位', () => {
  it('true = 不利、false = 有利、null = 缺数据', () => {
    expect(voteState(true)).toBe('unfavorable')
    expect(voteState(false)).toBe('favorable')
    expect(voteState(null)).toBe('missing')
  })

  it('仓位 = 有利票数 ÷ 4，五档', () => {
    expect(shareFromVotes(votes(false, false, false, false))).toEqual({ favorable: 4, missing: 0, share: 1 })
    expect(shareFromVotes(votes(false, true, false, false))).toEqual({ favorable: 3, missing: 0, share: 0.75 })
    expect(shareFromVotes(votes(true, true, false, false)).share).toBe(0.5)
    expect(shareFromVotes(votes(true, true, true, false)).share).toBe(0.25)
    expect(shareFromVotes(votes(true, true, true, true))).toEqual({ favorable: 0, missing: 0, share: 0 })
  })

  it('任一票缺数据就算不出，并数出缺几张', () => {
    expect(shareFromVotes(votes(false, null, false, false))).toEqual({ favorable: null, missing: 1, share: null })
    expect(shareFromVotes(votes(null, null, false, true))).toEqual({ favorable: null, missing: 2, share: null })
  })

  it('月份写成中文', () => {
    expect(monthLabel('2026-12')).toBe('2026 年 12 月')
    expect(monthLabel('2027-01')).toBe('2027 年 1 月')
  })
})

describe('buildMarketVotesView：用当前文件形状', () => {
  it('A股 3 / 4 张有利 → 75%，四行标签与白话读数', () => {
    const view = buildMarketVotesView(fixture(), 'cn')!
    expect(view.marketLabel).toBe('A股')
    expect(view.month).toBe('2026-12')
    expect(view.monthLabel).toBe('2026 年 12 月')
    expect(view.estimate).toBe(true)
    expect(view.favorable).toBe(3)
    expect(view.share).toBe(0.75)
    expect(view.shareText).toBe('75%')
    expect(view.portfolioText).toContain('A股那 36% 里拿 27%，其余 9% 放人民币现金')
    expect(view.rows.map(r => [r.label, r.stateLabel])).toEqual([
      ['本地估值', '有利'],
      ['本地趋势', '不利'],
      ['本地资金面', '有利'],
      ['全球（美国宏观攻守）', '有利'],
    ])
    const [valuation, trend, liquidity, global] = view.rows.map(r => r.detail)
    expect(valuation).toBe('沪深300 滚动 PE 12.85 倍（2026-12-01），近 10 年分位 66%（≥ 80% 才算偏贵）')
    expect(trend).toBe('沪深300 4082.27 点（2026-12-01），低于近 10 个月月末均价（跌破才算不利）')
    expect(liquidity).toBe('3M Shibor 1.40%（2026-12-01），3 个月前 1.43%（2026-09-30），降 0.03 个百分点（升 1 个百分点以上才算不利）')
    expect(global).toBe('美国宏观攻守：偏进攻（估计，等月末正式定档）；偏防守或防守才算不利')
    expect(view.frozen).toBeNull()
    expect(view.since).toBe('2026-12')
    expect(view.firstJudge).toBe('2030-01')
  })

  it('港股趋势票为 null → 暂缺 1 张票，算不出', () => {
    const view = buildMarketVotesView(fixture(), 'hk')!
    expect(view.marketLabel).toBe('港股')
    expect(view.favorable).toBeNull()
    expect(view.share).toBeNull()
    expect(view.missing).toBe(1)
    expect(view.shareText).toBe('暂缺 1 张票，算不出')
    expect(view.portfolioText).toBeNull()
    const trend = view.rows.find(r => r.key === 'trend')!
    expect(trend.stateLabel).toBe('缺数据')
    expect(trend.detail).toBe('恒指还没有 12 月的收盘价，这张票暂缺')
    const liquidity = view.rows.find(r => r.key === 'liquidity')!
    expect(liquidity.detail).toContain('1M HIBOR 3.55%（2026-12-01），3 个月前 3.01%（2026-09-30），升 0.54 个百分点')
    expect(view.rows.find(r => r.key === 'valuation')!.detail).toContain('恒指 PE 12.76 倍')
  })

  it('不看文件里的 favorable / share，按票重新数', () => {
    const raw = threeMarketVotesFixture() as { current: { markets: { A: Record<string, unknown> } } }
    raw.current.markets.A.favorable = 4
    raw.current.markets.A.share = 1
    const view = buildMarketVotesView(parseThreeMarketVotes(datasetPayload(raw)), 'cn')!
    expect(view.shareText).toBe('75%')
  })

  it('有冻结行时附上最近一次冻结；没有当月预估时用冻结行', () => {
    const base = fixture()
    const reading = base.current!.markets.A as MarketReading
    const frozenReading: MarketReading = { ...reading, votes: votes(false, false, true, true) }
    const withRow: ThreeMarketVotes = {
      ...base,
      rows: [
        { month: '2026-11', markets: { A: { ...reading, votes: votes(true, true, true, true) } } },
        { month: '2026-12', markets: { A: frozenReading } },
      ],
      current: { ...base.current!, month: '2027-01' },
    }
    const view = buildMarketVotesView(withRow, 'cn')!
    expect(view.estimate).toBe(true)
    expect(view.month).toBe('2027-01')
    expect(view.frozen).toMatchObject({ month: '2026-12', favorable: 2, share: 0.5, shareText: '50%' })

    const noCurrent = buildMarketVotesView({ ...withRow, current: null }, 'cn')!
    expect(noCurrent.estimate).toBe(false)
    expect(noCurrent.month).toBe('2026-12')
    expect(noCurrent.shareText).toBe('50%')
    expect(noCurrent.frozen).toBeNull()
    expect(noCurrent.rows.find(r => r.key === 'global')!.stateLabel).toBe('不利')
  })

  it('港股 21% 换算保留两位小数', () => {
    const base = fixture()
    const h = base.current!.markets.H!
    const data: ThreeMarketVotes = { ...base, current: { ...base.current!, markets: { H: { ...h, votes: votes(false, false, false, true) } } } }
    expect(buildMarketVotesView(data, 'hk')!.portfolioText).toContain('港股那 21% 里拿 15.75%，其余 5.25% 放人民币现金')
  })

  it('该市场没有读数时返回 null', () => {
    const base = fixture()
    expect(buildMarketVotesView({ ...base, current: { month: '2026-12', markets: {} } }, 'hk')).toBeNull()
  })
})

describe('parseThreeMarketVotes', () => {
  it('结构不对或全空时报错', () => {
    expect(() => parseThreeMarketVotes(null)).toThrow()
    expect(() => parseThreeMarketVotes({ current: null, rows: [] })).toThrow()
  })

  it('非布尔票当缺数据，冻结行按月份排序', () => {
    const parsed = parseThreeMarketVotes({
      current: null,
      rows: [
        { month: '2027-01', markets: { A: { votes: { valuation: false, trend: false, liquidity: false, global: false } } } },
        { month: '2026-12', markets: { A: { votes: { valuation: 'x', trend: false, liquidity: false, global: false } } } },
      ],
    })
    expect(parsed.rows.map(r => r.month)).toEqual(['2026-12', '2027-01'])
    expect(parsed.rows[0].markets.A!.votes.valuation).toBeNull()
    expect(parsed.rows[0].markets.A!.inputs.pe).toEqual({ value: null, date: null, percentile: null })
  })
})
