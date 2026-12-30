import { describe, expect, it } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { combinedStrategyFixture } from '../combined-strategy/fixture'
import { BROAD_ETFS } from '../investment-plan/ownerPlanDomestic'
import { dailyRecommendations } from './daily'

const now = new Date('2026-12-30T12:00:00Z')
const asOf = '2026-12-30'
const daily = { schemaVersion: 1, asOf, generatedAt: '2026-12-30T10:00:00Z', status: 'complete',
  source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
  calendar: 'cn', currency: null, units: {} }

function broadFile() {
  return { ...daily, hs300Bull: true, items: BROAD_ETFS.map(({ code, name }, i) => ({
    code, index: name, date: asOf, holding: i === 1,
    pending: ['buy', 'sell'][i] ?? null, lastSignal: i < 2 ? { date: asOf, side: ['buy', 'sell'][i] } : null,
  })) }
}

describe('策略行动清单', () => {
  it('正式档位与月内预估分开，月底等待新档，不拿旧比例下单', () => {
    const strategy = Object.assign(combinedStrategyFixture(), daily)
    strategy.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: null }
    const macro = Object.assign(compositeFixture(), { ...daily, calendar: 'us', asOf: '2026-12-29' })
    macro.current.final = { tier: 'lean-offense', equityShare: 0.85 }
    macro.current.driver = 'macro'
    macro.current.tactical = { ...macro.current.tactical, below: false, mtd: {
      month: '2026-12', days: 20, remaining: 2, average: 7250, prior9: 7384, sma10: 7370,
      threshold: 8721, below: true, lastClose: { date: '2026-12-29', value: 7393 }, source: '', display: '',
    } }
    const action = dailyRecommendations({ strategy, macro }, now).long[0].action
    expect(action).toMatch(/目标 85%.*月底或调至 70%.*等正式确认/)
    expect(dailyRecommendations({ strategy }, now).long[0].action).toContain('85%')
    expect(dailyRecommendations({ strategy, macro }, new Date('2026-12-31T22:00Z')).long[0].state).toBe('待更新')
  })

  it('四宽基只在下个开盘模拟，区分本机持有与错过的买点', () => {
    const broad = broadFile()
    const check = (date: Date, held: string[] = []) => dailyRecommendations({ broad }, date, held).long[1]
    expect(check(now).action).toMatch(/510300 12-31 开盘模拟买入/)
    expect(check(now).action).not.toContain('510500')
    expect(check(now, ['510500']).action).toContain('510500 12-31 开盘核对退出')
    expect(check(new Date('2026-12-31T01:30Z')).action).toContain('错过开盘')
    expect(check(new Date('2026-12-31T07:01Z')).state).toBe('待更新')
    broad.hs300Bull = false
    expect(check(now).state).toBe('待更新')
    broad.hs300Bull = true
    broad.items.pop()
    expect(check(now).state).toBe('待更新')
  })

  it('高分位只提醒暂缓新开，已持有仍按规则换仓，月度配置不得跨月沿用', () => {
    const bonds = { ...daily, latest: { date: asOf, pctPremium: 91, medPremium: 60 } }
    const refill = { ...daily, readings: [{ m: '2026-11', P: 1, D: 0, F: 0, T: 0,
      next: { t: '2026-12', refill: 0, R2: { mf: 0.15, eq: 0.85, cash: 0 } } }] }
    expect(dailyRecommendations({ bonds }, now).long[3].state).toBe('暂缓')
    expect(dailyRecommendations({ bonds }, now, [], true).long[3].action).toContain('已勾选持有')
    expect(dailyRecommendations({ refill }, now).long[4].action).toContain('1/4')
    expect(dailyRecommendations({ refill }, new Date('2027-01-01T15:00Z')).long[4].state).toBe('待更新')
  })

  it('冰点不发买单，缺失、过期、未来或部分数据只阻断对应项', () => {
    const theme = { ...daily, mood: { ice: true, iceFirst: true, score: 14, prevLimitUpToday: -1.1 } }
    const row = dailyRecommendations({ theme }, now).short[1]
    expect(row.state).toBe('模拟')
    expect(row.why).toContain('涨跌家数待同日更新')
    for (const file of [null, {}, { ...theme, status: 'partial' }, { ...theme, asOf: '2026-12-29' },
      { ...theme, generatedAt: '2026-12-31T04:00Z' }, { ...theme, mood: { ice: true } }]) {
      expect(dailyRecommendations({ theme: file }, now).short[1].state).toBe('待更新')
    }
  })

  it('标普基金溢价过高时暂停常规新增，不按旧净值直接发单', () => {
    const premium = { ...daily, funds: [{ code: '513500', kind: 'etf', tracks: '标普 500',
      latest: { date: asOf, close: 1.08, iopv: 1 } }] }
    const item = () => dailyRecommendations({ premium }, now).short[0]
    expect(item().state).toBe('暂缓')
    premium.funds[0].latest.close = 1.01
    expect(item().state).toBe('核对')
    premium.funds[0].latest.iopv = 0
    expect(item().state).toBe('待更新')
  })

  it('按上海时间跨元旦切换回购期限，日历未覆盖不推测', () => {
    const repo = (time: string) => dailyRecommendations({}, new Date(time)).short[2]
    expect(repo('2026-12-30T07:29Z').action).toContain('计息 4 天')
    expect(repo('2026-12-30T07:30Z').action).toContain('计息 1 天')
    expect(repo('2027-01-01T05:00Z').date).toBe('2027-01-04')
    expect(repo('2027-12-31T05:00Z').state).toBe('待更新')
  })

  it('提醒中签缴款，收盘后不提示当日申购', () => {
    const issuance = { ...daily, issues: [{ name: '甲', applyDate: asOf }, { name: '乙', lotDate: asOf }] }
    const row = dailyRecommendations({ issuance }, now).short[3]
    expect(row.action).toContain('乙 今日公布中签号')
    expect(row.lines).toEqual([])
    expect(row.priority).toBe(true)
  })
})
