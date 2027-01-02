import { describe, expect, it } from 'vitest'
import { addDays } from '../../../scripts/lib/trading-calendar.mjs'
import { derive } from '../../../scripts/lib/cbond-forward.mjs'
import { assess } from './health'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { cbondDecisionIssue } from './cbondDecision'
import { bondRecord as fixture } from './cbondDecision.fixtures'

describe('转债前推判定的冻结证据', () => {
  it.each([
    ['cbond', '2029-12-03'], ['cbondBsdl', '2030-01-02'],
  ] as const)('接受 %s 在满 36 个月首个交易日的确认', (key, date) => {
    const data = fixture(key, date)
    expect(data.decision).toMatchObject({ kind: 'first', date, verdict: '前推确认' })
    expect(cbondDecisionIssue(key, data, date)).toBeNull()
  })

  it('接受前推不成立，也接受未到终判时的首判不确定', () => {
    const date = '2030-01-02'
    const rejected = fixture('cbondBsdl', date, { poor: true })
    const uncertain = fixture('cbondBsdl', date, { drawdown: true })
    expect(rejected.decision.verdict).toBe('前推不成立')
    expect(uncertain.decision.verdict).toBe('不确定')
    expect(cbondDecisionIssue('cbondBsdl', rejected, date)).toBeNull()
    expect(cbondDecisionIssue('cbondBsdl', uncertain, date)).toBeNull()
  })

  it('验证终判和嵌套的首判各自对应的窗口与净值', () => {
    const date = '2032-01-02'
    const data = fixture('cbondBsdl', date, { drawdown: true })
    expect(data.decision).toMatchObject({ kind: 'final', date, verdict: '前推部分成立', first: { verdict: '不确定' } })
    expect(cbondDecisionIssue('cbondBsdl', data, date)).toBeNull()
    const badFirst = { ...data.decision.first, verdict: '前推确认' }
    expect(cbondDecisionIssue('cbondBsdl', { ...data, decision: { ...data.decision, first: badFirst } }, date)).toMatch(/首判/)
  })

  it('首判漏记过多时保留描述，只有不确定才进入终判', () => {
    const date = '2032-01-02'
    const stopped = fixture('cbondBsdl', date, { drawdown: true, misses: 7 })
    expect(stopped.decision).toMatchObject({ kind: 'first', missed: 7, verdict: '漏记过多，只描述不判定' })
    expect(cbondDecisionIssue('cbondBsdl', stopped, date)).toBeNull()
    const fabricated = { ...stopped.decision, kind: 'final', date, months: 60, first: stopped.decision }
    expect(cbondDecisionIssue('cbondBsdl', { ...stopped, decision: fabricated }, date)).toMatch(/首判/)

    const distributed = fixture('cbondBsdl', date, { drawdown: true, misses: 6 })
    for (const [additional, verdict] of [[4, '前推部分成立'], [5, '漏记过多，只描述不判定']] as const) {
      const delayedMonths = distributed.rankings.filter(ranking => ranking.rankDate > '2030-01-02').slice(0, additional)
      const rankings = distributed.rankings.filter(ranking => !delayedMonths.includes(ranking))
      const missedRankings = [...distributed.missedRankings, ...delayedMonths.map(row => row.rankDate)]
      const ledger = { ...distributed, rankings, missedRankings }
      const audited = { ...ledger, ...derive(ledger) }
      expect(audited.decision).toMatchObject({ kind: 'final', missed: 6 + additional, verdict, first: { verdict: '不确定' } })
      expect(cbondDecisionIssue('cbondBsdl', audited, date)).toBeNull()
    }
  })

  it('首月漏记时用真实首份及时写入的名单顺延 36 个月', () => {
    const date = '2030-01-02'
    const data = fixture('cbond', date, { delayed: true })
    expect(data.decision.date).toBe(date)
    const record = MONITOR_RECORDS.find(r => r.sources[0] === 'cbond')!
    const checked = assess(record, { cbond: {data} }, new Date(date + 'T12:00Z'))
    expect(checked.results).toMatchObject([{ label: '前推确认', date }])
    expect(checked.metrics?.trail[0].date).toBe('2026-12-31')
    expect(checked.due).toBeUndefined()
    expect(checked.next).toBeUndefined()
    expect(cbondDecisionIssue('cbond', data, date)).toBeNull()
    expect(cbondDecisionIssue('cbond', { ...data, missedRankings: [] }, date)).toMatch(/漏记/)
  })

  it('区分 6 次漏记、7 次只描述与被伪装成结论的描述', () => {
    const date = '2029-12-03'
    const atLimit = fixture('cbond', date, { misses: 6 })
    const overLimit = fixture('cbond', date, { misses: 7 })
    expect(atLimit.decision.verdict).toBe('前推确认')
    expect(overLimit.decision.verdict).toBe('漏记过多，只描述不判定')
    expect(cbondDecisionIssue('cbond', atLimit, date)).toBeNull()
    expect(cbondDecisionIssue('cbond', overLimit, date)).toBeNull()
    expect(cbondDecisionIssue('cbond', { ...overLimit, decision: { ...overLimit.decision, verdict: '前推确认', missed: 6 } }, date)).toMatch(/漏记/)
  })

  it('拒绝未成熟、错误窗口、未来和自行改变的判词与门槛', () => {
    const date = '2030-01-04'
    const data = fixture('cbondBsdl', date)
    for (const patch of [
      { date: '2029-12-31' }, { date: '2030-01-04' }, { months: 60 }, { kind: 'final' },
      { verdict: '暂未证伪' }, { verdict: '前推部分成立' }, { O1: false }, { excess: 0.2 },
      { strategy: { ...data.decision.strategy, days: 5 } },
    ]) expect(cbondDecisionIssue('cbondBsdl', { ...data, decision: { ...data.decision, ...patch } }, date)).toBeTruthy()
    expect(cbondDecisionIssue('cbondBsdl', data, '2030-01-01')).toMatch(/日期/)
  })

  it('拦截重复漏记月、榜单、日净值和对照指数，以及缺少任一月的排名证据', () => {
    const date = '2029-12-03'
    const data = fixture('cbond', date, { misses: 1 })
    const changes = [
      { missedRankings: [...data.missedRankings, data.missedRankings[0]] },
      { missedRankings: [...data.missedRankings, addDays(data.missedRankings[0], -1)] },
      { rankings: [...data.rankings, data.rankings[0]] },
      { daily: [data.daily[0], ...data.daily] },
      { index: [data.index[0], ...data.index] },
      { prices: [data.prices[0], ...data.prices] },
      { rankings: data.rankings.slice(0, -1) },
      { bonds: undefined },
      { ended: [['113001', '2029-01-04', 'credit', '2029-01-10'], ['113001', '2029-01-04', 'redeem', '2029-01-10']] },
    ]
    for (const patch of changes) expect(cbondDecisionIssue('cbond', { ...data, ...patch }, date)).toBeTruthy()
  })

  it('拦截晚写名单、交易日缺口和与冻结收盘不一致的日净值', () => {
    const date = '2029-12-03'
    const data = fixture('cbond', date)
    const [first, ...other] = data.rankings
    const rankings = [{ ...first, recordedAt: '2026-12-01T07:00:00Z' }, ...other]
    expect(cbondDecisionIssue('cbond', { ...data, rankings }, date)).toMatch(/成交截止后/)

    const missing = '2027-01-04'
    const hole = {
      ...data,
      index: data.index.filter(row => row[0] !== missing),
      prices: data.prices.filter(row => row[0] !== missing),
    }
    expect(cbondDecisionIssue('cbond', { ...hole, ...derive(hole) }, date)).toMatch(/缺交易日/)

    const daily = data.daily.map(([day, nav, hold], i) => [day, i === 1 ? nav + 0.05 : nav, hold])
    expect(cbondDecisionIssue('cbond', { ...data, daily }, date)).toMatch(/冻结收盘/)
  })
})
