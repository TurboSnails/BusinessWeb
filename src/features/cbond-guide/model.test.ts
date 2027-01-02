import { describe, expect, it } from 'vitest'
import { ALERTS, FORWARD, NEXT } from './fixtures'
import { alertCoverage, bondWindowText, domesticBondList, nextBuyDay, guideState, modelHoldings, rankingBonds, urgentAlerts } from './model'

const data = { ...FORWARD, rankings: [...FORWARD.rankings, NEXT] }
const missed = { ...data, missedRankings: [NEXT.rankDate] }

describe('L-093 北京时间状态', () => {
  it.each([
    ['2026-12-31T06:59:59Z', 'before-close', FORWARD],
    ['2026-12-31T07:00:00Z', 'waiting-list', FORWARD],
    ['2026-12-31T09:00:00Z', 'list-ready', data],
    ['2027-01-02T10:00:00Z', 'list-ready', data],
    ['2027-01-04T06:59:59Z', 'rebalance-today', data],
    ['2027-01-04T07:00:00Z', 'switching', data],
    ['2027-01-04T07:00:00Z', 'late', FORWARD],
    ['2027-01-05T10:00:00Z', 'missed', missed],
    ['2026-12-05T10:00:00Z', 'holding', FORWARD],
    ['2027-12-31T08:00:00Z', 'unconfirmed', data],
    ['2028-01-01T10:00:00Z', 'unconfirmed', data],
  ] as const)('%s → %s', (instant, key, source) => {
    expect(guideState(source, new Date(instant)).key).toBe(key)
  })

  it('跨年调仓用 12-31 排序、01-04 成交，休市期间沿用同一窗口', () => {
    const state = guideState(data, new Date('2027-01-01T07:00:00Z'))
    expect(state.schedule).toEqual({ rankDate: '2026-12-31', execDate: '2027-01-04' })
    expect(state.pending).toEqual(NEXT)
    const holding = guideState(FORWARD, new Date('2026-12-05T07:00:00Z'))
    expect(holding.schedule).toEqual(state.schedule)
    expect(holding.days).toBeGreaterThan(0)
  })

  it.each(['2027-01-04T07:00:00Z', '2027-01-04T07:00:01Z'])('拒绝在截止或更晚写入的名单 %s', recordedAt => {
    const bad = { ...data, rankings: [...FORWARD.rankings, { ...NEXT, recordedAt }] }
    const state = guideState(bad, new Date('2027-01-04T08:00:00Z'))
    expect(state.key).toBe('late')
    expect(state.pending).toBeNull()
  })

  it('未到写入时间仍等候；迟到的 14:59 写入可用至成交截止', () => {
    const delayed = { ...data, rankings: [...FORWARD.rankings, { ...NEXT, recordedAt: '2027-01-04T06:59:00Z' }] }
    expect(guideState(delayed, new Date('2027-01-04T06:58:59Z')).key).toBe('waiting-list')
    expect(guideState(delayed, new Date('2027-01-04T06:59:00Z')).key).toBe('rebalance-today')
  })

  it('漏记不采用已出现的名单，旧名单不填补新名单，模型持仓有自己的期次和报价日期', () => {
    const now = new Date('2026-12-31T10:00:00Z')
    expect(guideState(FORWARD, now).pending).toBeNull()
    expect(guideState({ ...data, missedRankings: [NEXT.rankDate] }, now).pending).toBeNull()
    expect(rankingBonds(guideState(data, now).pending).map(row => row.code)).toEqual(['113001', '123002'])
    expect(modelHoldings(data)).toMatchObject({
      rankDate: '2026-11-30',
      bonds: [{ code: '127110', price: 131.649, priceDate: '2026-12-04' }, { code: '123091' }],
    })
    expect(modelHoldings(null)).toEqual({ rankDate: null, bonds: [] })
  })
})

describe('风险核查', () => {
  const bonds = [...rankingBonds(NEXT), ...modelHoldings(FORWARD).bonds]
  it('未知只阻止相关行；强赎排在到期兑付前面', () => {
    const now = new Date('2026-12-07T08:41:00Z')
    expect(alertCoverage(ALERTS, bonds, now)).toMatchObject({ globallyBlocked: false, unknown: new Set(['123002']) })
    expect(urgentAlerts(ALERTS, bonds).map(([code]) => code)).toEqual(['127110', '123091'])
  })

  it('整表在缺失、最近收盘核查过早或超过两个交易日时关闭', () => {
    expect(alertCoverage(null, bonds, new Date('2026-12-07T08:41:00Z')).globallyBlocked).toBe(true)
    const early = { ...ALERTS, checkedAt: '2026-12-07T07:59:59Z' }
    // 收盘后 19:00 前仍接受上一交易日 16:00 之后的检查；19:00 起要求当天 16:00 之后的那次
    expect(alertCoverage(early, bonds, new Date('2026-12-07T08:41:00Z')).globallyBlocked).toBe(false)
    expect(alertCoverage(early, bonds, new Date('2026-12-07T11:00:00Z')).globallyBlocked).toBe(true)
    expect(alertCoverage({ ...ALERTS, checkedAt: '2026-12-04T07:59:59Z' }, bonds, new Date('2026-12-07T02:00:00Z')).globallyBlocked).toBe(true)
    expect(alertCoverage(ALERTS, bonds, new Date('2026-12-10T06:00:00Z')).globallyBlocked).toBe(true)
  })

  it('公告日期按北京时间核对，盘前与休市日允许更新', () => {
    const now = new Date('2027-01-01T08:41:00Z')
    const holiday = { ...ALERTS, asOf: '2027-01-01', generatedAt: '2027-01-01T08:40:00Z', checkedAt: '2027-01-01T08:40:00Z' }
    expect(alertCoverage(holiday, bonds, now)).toMatchObject({ close: '2026-12-31', globallyBlocked: false })
    expect(alertCoverage({ ...holiday, asOf: '2027-01-02' }, bonds, now).globallyBlocked).toBe(true)
    expect(alertCoverage({ ...holiday, asOf: '2026-12-31' }, bonds, now).globallyBlocked).toBe(true)
    expect(alertCoverage({ ...holiday, generatedAt: '2027-01-01T08:42:00Z' }, bonds, now).globallyBlocked).toBe(true)
    expect(urgentAlerts(holiday, bonds).map(([code]) => code)).toEqual(['127110', '123091'])
  })

  it('未覆盖名单中的代码即使标成无公告也关闭该行', () => {
    const coverage = { ...ALERTS.coverage, codes: ['127110', '123002', '123091'] }
    expect(alertCoverage({ ...ALERTS, coverage }, bonds, new Date('2026-12-07T08:41:00Z')).unknown).toEqual(new Set(['113001', '123002']))
  })
})

it('境内三日与指南首日共用月末起点，过了首日仍显示本期截止日', () => {
  const window = '1 月 4 日开始，最晚 1 月 6 日收盘前核对名单'
  for (const at of ['2026-12-26T09:00', '2027-01-04T15:00', '2027-01-06T14:59']) {
    expect(bondWindowText(new Date(at + ':00+08:00'))).toBe(window)
  }
  expect(nextBuyDay(new Date('2026-12-31T14:59:00+08:00'))).toBe('2026-12-31')
  expect(nextBuyDay(new Date('2026-12-31T15:00:00+08:00'))).toBe('2027-01-04')
})

it('名单与公告到齐才报数量，已公告和停止交易的都排除', () => {
  const now = new Date('2026-12-07T08:41:00Z')
  expect(domesticBondList(null, ALERTS, now).count).toBeNull()
  expect(domesticBondList(FORWARD, null, now).count).toBeNull()
  expect(domesticBondList(FORWARD, ALERTS, now)).toMatchObject({
    count: 0, excluded: ['广核转债（127110）已公告提前收回，不要买。', '长海转债（123091）到期赎回，不要买。'],
  })
  const alerts = { ...ALERTS, bonds: { ...ALERTS.bonds, '127110': { name: '广核转债', status: 'clear' as const } } }
  expect(domesticBondList(FORWARD, alerts, now).count).toBe(1)
  const ended = { ...FORWARD, holdings: FORWARD.holdings.map(h => ({ ...h, ended: { kind: 'redeem', lb: '2026-12-04' } })) }
  expect(domesticBondList(ended, alerts, now).excluded).toContain('广核转债（127110）已停止交易。')
})

it('本期名单未按时记录时，不能拿上期名单算本期可买数', () => {
  const now = new Date('2027-01-05T09:00:00+08:00')
  const currentAlerts = { ...ALERTS, asOf: '2027-01-04', checkedAt: '2027-01-04T09:00:00Z', generatedAt: '2027-01-04T09:00:00Z' }
  expect(domesticBondList(FORWARD, currentAlerts, now).count).toBeNull()
  expect(domesticBondList(data, currentAlerts, now)).toMatchObject({ preview: false, rank: NEXT.rankDate, count: 1 })
})
