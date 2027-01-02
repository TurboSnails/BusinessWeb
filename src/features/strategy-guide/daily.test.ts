import { realRegistry } from '../research-registry/realRegistry.fixture'
import { describe, expect, it } from 'vitest'
import { compositeFixture } from '../macro-posture/composite/fixture'
import { combinedStrategyFixture } from '../combined-strategy/fixture'
import { BROAD_ETFS } from '../investment-plan/ownerPlanDomestic'
import { refill as refillBook } from '../strategy-health/managedDecisions.fixtures'
import { summarize as summarizeRefill } from '../../../scripts/lib/refill-shadow.mjs'
import { bondLedger, bondRecord } from '../strategy-health/cbondDecision.fixtures'
import { dailyRecommendations, needsUpdate } from './daily'
import { forwardMap } from './forwardEvidence'

const registry = realRegistry
const now = new Date('2026-12-30T12:00:00Z')
const asOf = '2026-12-30'
const daily = { schemaVersion: 1, asOf, generatedAt: '2026-12-30T10:00:00Z', status: 'complete',
  source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
  calendar: 'cn', currency: null, units: {} }

function broadFile() {
  return { ...daily, hs300Bull: true, items: BROAD_ETFS.map(({ code, name }, i) => ({
    code, index: name, date: asOf, close: 5, holding: i === 1,
    pending: i < 2 ? ['buy', 'sell'][i] : null, lastSignal: i < 2 ? { date: asOf, side: ['buy', 'sell'][i] } : null,
  })) }
}

describe('策略行动清单', () => {
  it('复用前推判词时也核对当前登记，暂停新增时保留已持有转债的风险提醒', () => {
    const rank = '2026-12-31'
    const stamp = new Date(rank + 'T11:00:00Z')
    const fresh = { ...daily, asOf: rank, generatedAt: rank + 'T10:00:00Z' }
    const snapshots = {
      bonds: { ...fresh, latest: { date: rank, pctPremium: 25, medPremium: 20 } },
      cbond: { ...fresh, ...bondLedger('cbond', rank) },
      refill: { ...daily, ...refillBook([], [], 0), generatedAt: daily.generatedAt, expectedLagDays: 45, frequency: 'monthly', calendar: 'us' },
    }
    const reviews = forwardMap(snapshots, stamp, ['cbond', 'refill'], registry)
    expect(reviews.cbond?.state).toBe('pending')
    expect(reviews.refill?.state).toBe('pending')
    const changed = { rows: registry.rows.filter(r => r.key !== 'L-093#2' && r.key !== 'L-007') }
    const [bond, refill] = dailyRecommendations(snapshots, stamp, [], true, reviews, changed).long.slice(3)
    expect(bond.action).toMatch(/强赎与信用.*暂停新增/)
    expect(bond.why).toContain('L-093#2')
    expect(refill.why).toContain('L-007')
    expect(refill.state).toBe('待更新')
    const mixed = dailyRecommendations(snapshots, stamp, [], false, { refill: reviews.cbond }, registry).long[4]
    expect(mixed.why).toContain('不匹配')
  })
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
    const action = dailyRecommendations({ strategy, macro }, now, [], false, {}, registry).long[0].action
    expect(action).toContain('模拟方案')
    const missing = { rows: registry.rows.filter(r => r.key !== 'L-015') }
    const paused = dailyRecommendations({ strategy, macro }, now, [], false, {}, missing).long[0]
    expect(paused.state).toBe('待更新')
    expect(paused.why).toContain('L-015')
    expect(paused.action).not.toContain('%')
    expect(action).toMatch(/目标 85%.*月底或调至 70%.*等正式确认/)
    expect(dailyRecommendations({ strategy }, now, [], false, {}, registry).long[0].action).toContain('85%')
    expect(dailyRecommendations({ strategy, macro }, new Date('2026-12-31T22:00Z'), [], false, {}, registry).long[0].state).toBe('待更新')
  })

  it('月初正常等定档不报故障，截止日后仍未发布才报待更新', () => {
    const strategy = Object.assign(combinedStrategyFixture(), { ...daily, calendar: 'us', asOf: '2026-12-31', generatedAt: '2026-12-31T22:00:00Z' })
    strategy.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: null }
    const read = (day: string) => dailyRecommendations({ strategy }, new Date(day + 'T14:00:00+08:00'), [], false, {}, registry).long[0]
    for (const day of ['2027-01-01', '2027-01-02']) {
      expect(needsUpdate(read(day))).toBe(false)
      expect(read(day).action).toContain('12 月档位预计北京时间 1 月 2 日中午公布')
      expect(read(day).action).not.toContain('85%')
    }
    expect(needsUpdate(read('2027-01-03'))).toBe(true)
  })

  it('月末盘中写入的档位不能定仓，收盘后发布才生效', () => {
    const strategy = Object.assign(combinedStrategyFixture(), { ...daily, calendar: 'us', generatedAt: '2026-12-31T12:00Z' })
    strategy.current.official = { month: '2026-12', tier: 'neutral', previousTier: 'lean-offense' }
    const read = (iso: string) => dailyRecommendations({ strategy }, new Date(iso), [], false, {}, registry).long[0]

    expect(read('2026-12-31T15:00Z')).toMatchObject({ state: '待更新' })
    expect(read('2027-01-01T06:00+08:00')).toMatchObject({ state: '待更新', availability: 'scheduled' })
    expect(read('2027-01-01T06:00+08:00').action).not.toContain('%')

    Object.assign(strategy, { asOf: '2026-12-31', generatedAt: '2026-12-31T21:05Z' })
    expect(read('2026-12-31T21:00Z').action).not.toContain('%')
    for (const iso of ['2027-01-01T05:06+08:00', '2027-01-01T11:00-05:00']) {
      expect(read(iso)).toMatchObject({ state: '模拟', date: '2026-12' })
      expect(read(iso).action).toContain('目标 70%')
    }
  })

  it('四宽基只在下个开盘模拟，区分本机持有与错过的买点', () => {
    const broad = broadFile()
    const check = (date: Date, held: string[] = []) => dailyRecommendations({ broad }, date, held, false, {}, registry).long[1]
    expect(check(now).action).toMatch(/510300 12-31 开盘模拟买入/)
    expect(check(now).action).not.toContain('510500')
    expect(check(now, ['510500']).action).toContain('510500 12-31 开盘核对退出')
    expect(check(new Date('2026-12-31T01:30Z')).action).toContain('错过开盘')
    expect(check(new Date('2026-12-31T07:01Z')).state).toBe('待更新')
    broad.hs300Bull = false
    expect(check(now).state).toBe('待更新')
    broad.items[0] = { ...broad.items[0], pending: null, lastSignal: null }
    expect(check(now, ['510500']).action).toContain('510500 12-31 开盘核对退出')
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
    expect(dailyRecommendations({ refill }, now).long[4].state).toBe('待更新')
    const verified = { ...daily, ...refillBook([], [], 0), generatedAt: daily.generatedAt, expectedLagDays: 45, frequency: 'monthly', calendar: 'us' }
    expect(dailyRecommendations({ refill: verified }, now).long[4].why).toContain('尚未核对研究登记')
    expect(dailyRecommendations({ refill: verified }, now, [], false, undefined, registry).long[4].action).toContain('0/4')
    expect(dailyRecommendations({ refill: verified }, new Date('2027-01-01T15:00Z'), [], false, undefined, registry).long[4].state).toBe('待更新')
  })

  it('已结算的一段跌破下限，即使当前信号触发也不发回补配置', () => {
    const raw = { ...daily, ...refillBook([0, 7], [0]), generatedAt: '2027-07-06T11:00:00Z', expectedLagDays: 45, frequency: 'monthly', calendar: 'us' }
    expect(raw.readings.at(-1)!.next!.refill).toBe(1)
    const item = dailyRecommendations({ refill: raw }, new Date('2027-07-06T12:00:00Z')).long[4]
    expect(item.state).toBe('暂缓')
    expect(item.why).toContain('谷底回补 · 前推不成立')
    expect(item.why + item.action).not.toMatch(/模拟比例|补足股票/)
    expect(needsUpdate(item)).toBe(false)
  })

  it('已冻结读数对应的收益缺行时，不能把否决退回等待并重新显示回补操作', () => {
    const stamp = new Date('2027-03-05T14:00:00Z')
    const data = refillBook([1, 3], [1], 3)
    const raw = { ...daily, ...data, generatedAt: stamp.toISOString(), expectedLagDays: 45, frequency: 'monthly', calendar: 'days' }
    const read = (refill: typeof raw) => dailyRecommendations({ refill }, stamp, [], false, undefined, registry).long[4]
    expect(raw.readings.at(-1)!.next!.refill).toBe(1)
    expect(read(raw)).toMatchObject({ state: '暂缓', why: expect.stringContaining('前推不成立') })

    const months = raw.months.slice(0, 1)
    const truncated = read({ ...raw, months, summary: summarizeRefill(raw.readings, months) })
    expect(truncated).toMatchObject({ state: '待更新', why: expect.stringContaining('2027-01') })
    expect(truncated.action).not.toContain('补足股票')
  })

  it('估值正常也需核对前推，失败时停新增，只保留已有持仓的风险提醒', () => {
    const date = '2029-12-03', stamp = new Date(date + 'T12:00:00Z')
    const meta = { ...daily, asOf:date, generatedAt:stamp.toISOString() }
    const bonds = { ...meta, latest: { date, pctPremium: 25, medPremium: 20 } }
    const cbond = { ...meta, ...bondRecord('cbond', date, { poor: true }) }
    expect(dailyRecommendations({ bonds }, stamp).long[3].state).toBe('待更新')
    const item = dailyRecommendations({ bonds, cbond }, stamp).long[3]
    expect(item.state).toBe('暂缓')
    expect(item.why).toContain('前推不成立')
    const held = dailyRecommendations({ bonds, cbond }, stamp, [], true).long[3]
    expect(held.action).toMatch(/强赎与信用.*暂停新增/)
    // 合成判定日在交易日历覆盖期外，日期缺失时也不能提示入场。
    const window = dailyRecommendations({}, new Date('2026-12-31T10:00:00Z'), [], true).long[3]
    expect(window.action).toMatch(/强赎与信用.*暂停新增和按名单换仓/)
    expect(window.action).not.toContain('核对换仓进度')
    const positive = dailyRecommendations({ bonds, cbond:{ ...meta, ...bondRecord('cbond', date) } }, stamp, [], false, undefined, registry).long[3]
    expect(positive.why).toContain('前推确认')
    expect(positive.state).not.toBe('按计划')
    const rank = '2026-12-31'
    const fresh = { ...daily, asOf:rank, generatedAt:rank + 'T10:00:00Z' }
    const pending = dailyRecommendations({
      bonds:{...fresh, latest:{...bonds.latest, date:rank}}, cbond:{...fresh, ...bondLedger('cbond', rank)},
    }, new Date(rank + 'T11:00:00Z'), [], false, undefined, registry).long[3]
    expect(pending.state).toBe('模拟')
    expect(pending.action).toContain('仅模拟')
    expect(positive.action).not.toContain('预留额度')
  })

  it('等到当期名单按时冻结后才提示模拟换仓，上期漏记不阻断本期', () => {
    const rankDate = '2026-12-31'
    const ranking = { rankDate, recordedAt: rankDate + 'T09:00:00Z', picks: [['113001', '甲', 100, 0, 100]] }
    const previous = { ...ranking, rankDate: '2026-11-30', recordedAt: '2026-11-30T09:00:00Z' }
    const stamp = new Date('2027-01-02T10:00:00Z')
    const book = { rankings: [previous], missedRankings: [] }
    const bonds = { ...daily, asOf: rankDate, generatedAt: rankDate + 'T10:00:00Z',
      latest: { date: rankDate, pctPremium: 25, medPremium: 20 } }
    const review = { cbond: { key: 'cbond', state: 'pending', detail: '仍在积累前推证据', tracking: true, asOf: rankDate } } as const
    const read = (cbond: unknown, held = false, date = stamp) =>
      dailyRecommendations({ bonds, cbond }, date, [], held, review, registry).long[3]

    const waiting = read(book)
    expect(waiting).toMatchObject({ state: '待更新', availability: 'scheduled', action: expect.stringContaining('本期名单待公布') })
    expect(needsUpdate(waiting)).toBe(false)
    expect(read(book, true)).toMatchObject({ state: '核对', action: expect.stringMatching(/强赎与信用.*本期名单待公布/) })
    expect(read(book, true).action).not.toContain('核对模拟换仓进度')
    const ready = { rankings: [ranking], missedRankings: [previous.rankDate] }
    expect(read(ready)).toMatchObject({ state: '模拟', action: expect.stringContaining('仅模拟核对新名单') })
    expect(read(ready, true).action).toContain('2027-01-04 至 2027-01-06 核对模拟换仓进度')
  })

  it('本期明确漏记或逾期的名单不提示换仓，已持有者仍看风险', () => {
    const asOf = '2027-01-04'
    const rankDate = '2026-12-31'
    const stamp = new Date('2027-01-05T02:00:00Z')
    const prior = { rankDate: '2026-11-30', recordedAt: '2026-11-30T09:00:00Z', picks: [['113001', '甲', 100, 0, 100]] }
    const bonds = { ...daily, asOf, generatedAt: asOf + 'T10:00:00Z',
      latest: { date: asOf, pctPremium: 25, medPremium: 20 } }
    const review = { cbond: { key: 'cbond', state: 'pending', detail: '仍在积累前推证据', tracking: true, asOf } } as const
    const read = (cbond: unknown, held: boolean) =>
      dailyRecommendations({ bonds, cbond }, stamp, [], held, review, registry).long[3]
    const late = { ...prior, rankDate, recordedAt: '2027-01-04T07:00:00Z' }
    const timely = { ...late, recordedAt: '2027-01-04T06:59:59Z' }
    for (const [cbond, reason] of [
      [{ rankings: [prior], missedRankings: [rankDate] }, '本期名单已漏记'],
      [{ rankings: [prior], missedRankings: [] }, '本期名单未在截止前核实'],
      [{ rankings: [prior, late], missedRankings: [] }, '本期名单未在截止前核实'],
    ] as const) {
      const open = read(cbond, false)
      const held = read(cbond, true)
      expect(open).toMatchObject({ state: '暂缓', action: reason + '，本期不调仓。' })
      expect(held.state).toBe('核对')
      expect(held.action).toContain('先查强赎与信用风险。' + open.action)
      expect(held.action + open.action).not.toMatch(/新名单|换仓进度/)
    }
    expect(read({ rankings: [prior, timely], missedRankings: [] }, true).action).toContain('核对模拟换仓进度')
    expect(read({ rankings: null }, true).action).toMatch(/强赎与信用.*本期名单记录待核对/)
  })

  it('冰点不发买单，缺失、过期、未来或部分数据只阻断对应项', () => {
    const theme = { ...daily, mood: { ice: true, iceFirst: true, score: 14, prevLimitUpToday: -1.1 } }
    const row = dailyRecommendations({ theme }, now, [], false, {}, registry).short[1]
    expect(row.state).toBe('模拟')
    expect(row.why).toContain('涨跌家数待同日更新')
    for (const file of [null, {}, { ...theme, status: 'partial' }, { ...theme, asOf: '2026-12-29' },
      { ...theme, generatedAt: '2026-12-31T04:00Z' }, { ...theme, mood: { ice: true } }]) {
      expect(dailyRecommendations({ theme: file }, now, [], false, {}, registry).short[1].state).toBe('待更新')
    }
  })

  it('短线情绪只认已收盘快照，市场宽度单独核对；沿用的分项不冒充当日表现', () => {
    const mood = { ice: true, iceFirst: true, score: 14, prevLimitUpToday: 0, prevLimitUpCount: 3, prevLimitUpSourceDate: asOf }
    const theme = { ...daily, mood }
    const breadth = { ...daily, latest: { date: asOf, up: 100, down: 80 } }
    const preClose = asOf + 'T06:59:59Z'
    const read = (t: unknown, b: unknown = breadth) => dailyRecommendations({ theme: t, breadth: b }, now, [], false, {}, registry).short[1]
    expect(read({ ...theme, generatedAt: preClose }).state).toBe('待更新')
    expect(read({ ...theme, calendar: 'us' }).state).toBe('待更新')
    expect(read(theme, { ...breadth, generatedAt: preClose }).why).toContain('涨跌家数待同日更新')
    expect(read(theme).why).toMatch(/3 只.*0%.*上涨 100 家/)
    const gap = { ...mood, prevLimitUpToday: null, prevLimitUpCount: 0, prevLimitUpSourceDate: '2026-12-28' }
    expect(read({ ...theme, mood: gap }).why).toMatch(/无有效样本.*沿用 2026-12-28/)
    expect(read({ ...theme, mood: { ...gap, prevLimitUpSourceDate: '2026-12-31' } }).state).toBe('待更新')
    expect(read({ ...theme, mood: { ...gap, prevLimitUpToday: -2 } }).state).toBe('待更新')
  })

  it('标普基金溢价过高时暂停常规新增，不按旧净值直接发单', () => {
    const premium = { ...daily, funds: [{ code: '513500', kind: 'etf', tracks: '标普 500',
      latest: { date: asOf, close: 1.08, iopv: 1 } }] }
    const item = () => dailyRecommendations({ premium }, now, [], false, {}, registry).short[0]
    expect(item().state).toBe('暂缓')
    premium.funds[0].latest.close = 1.01
    expect(item().state).toBe('核对')
    const missing = { rows: registry.rows.filter(row => row.id !== 'L-112') }
    expect(dailyRecommendations({ premium }, now, [], false, {}, missing).short[0].why).toContain('L-112')
    for (const patch of [{ navCheck: { mismatches: [{}] } }, { status: 'partial' },
      { generatedAt: '2026-12-30T13:00:00Z' }, { funds: [...premium.funds, ...premium.funds] }]) {
      expect(dailyRecommendations({ premium: { ...premium, ...patch } }, now, [], false, {}, registry).short[0].state).toBe('待更新')
    }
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
