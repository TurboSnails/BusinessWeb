import { expect, it } from 'vitest'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { forwardEvidence } from '../strategy-guide/forwardEvidence'
import { bondLedger } from '../strategy-health/cbondDecision.fixtures'
import { cbondTasks } from '../invest-home/ownerModel'
import { dailyRecommendations, needsUpdate } from '../strategy-guide/daily'
import { bondEntry, currentBondWindow } from './decision'

const now = new Date('2027-01-01T10:00:00+08:00')
const market = {
  schemaVersion: 1, status: 'complete', frequency: 'daily', expectedLagDays: 3, calendar: 'cn',
  source: [{ id: 'test', url: null, fetchedAt: null }], currency: null, units: {},
  asOf: '2026-12-31', generatedAt: '2026-12-31T10:00:00Z',
  latest: { date: '2026-12-31', medPremium: 60, pctPremium: 90 },
}
it.each([
  [market, '暂缓'],
  [{ ...market, latest: { ...market.latest, pctPremium: 89.9 } }, '核对'],
  [null, '待更新'],
  [{ ...market, status: 'partial' }, '待更新'],
  [{ ...market, latest: { ...market.latest, pctPremium: 101 } }, '待更新'],
  [{ ...market, generatedAt: '2027-01-02T00:00:00Z' }, '待更新'],
  [{ ...market, latest: { ...market.latest, date: '2026-12-30' } }, '待更新'],
  [{ ...market, asOf: '2026-12-30', latest: { ...market.latest, date: '2026-12-30' } }, '待更新'],
] as const)('未持有者首页与行动清单按同一估值判断 %#', (bonds, state) => {
  const entry = bondEntry(bonds, now)
  expect(entry.state).toBe(state)
  const cbond = { ...market, ...bondLedger('cbond', market.asOf) }
  const review = forwardEvidence('cbond', cbond, now)
  const [task] = cbondTasks({ now, market: bonds, capital: 1_000_000, started: true, bought: ['cash'], review })
  const item = dailyRecommendations({ bonds, cbond }, now, [], false, undefined, realRegistry).long[3]
  expect(item.state).toBe(state === '核对' ? '模拟' : state)
  expect(task.note).toContain(item.action)
  if (state !== '核对') expect(item.action).toBe(entry.action)
  else expect(item.action).toContain('仅模拟核对')
  expect(task.title + task.note).not.toMatch(/可以买|按新名单买/)
})

it('前推缺失时核对持仓风险，暂停换仓提示，日历未知不催办', () => {
  const held = dailyRecommendations({}, now, [], true).long[3]
  expect(held.state).toBe('核对')
  expect(needsUpdate(held)).toBe(true)
  expect(needsUpdate({ ...held, state: '待更新', availability: 'scheduled' })).toBe(false)
  expect(held.action).toContain('先查强赎与信用风险')
  expect(held.action).not.toContain('核对换仓进度')
  const reviewed = { ...market, ...bondLedger('cbond', market.asOf) }
  expect(dailyRecommendations({ cbond: reviewed }, now, [], true, undefined, realRegistry).long[3].action).toContain('2027-01-04 至 2027-01-06')
  const noRegistry = dailyRecommendations({ cbond: reviewed }, now, [], true).long[3]
  expect(noRegistry.action).toContain('先查强赎与信用风险')
  expect(noRegistry.action).not.toContain('2027-01-04 至 2027-01-06')
  expect(held.action).toContain('估值待更新')
  expect(currentBondWindow(new Date('2040-01-04T10:00:00+08:00'))).toBeNull()
})

it('月底收盘开始核对，第三个交易日收盘后停止，收盘后旧估值不可用', () => {
  const at = (t: string) => new Date(t + ':00+08:00')
  expect(currentBondWindow(at('2026-12-31T14:59'))).toBeNull()
  for (const t of ['2026-12-31T15:00', '2027-01-04T15:00', '2027-01-06T14:59'])
    expect(currentBondWindow(at(t))?.end).toBe('2027-01-06')
  expect(currentBondWindow(at('2027-01-06T15:00'))).toBeNull()
  expect(bondEntry(market, at('2027-01-04T15:00')).state).toBe('待更新')
})

it('月中估值正常也只等下一份名单', () => {
  const date = '2027-01-14'
  const bonds = { ...market, generatedAt: date + 'T10:00:00Z', asOf: date, latest: { ...market.latest, date, pctPremium: 50 } }
  const mid = new Date('2027-01-15T09:00:00+08:00')
  const cbond = { ...bonds, ...bondLedger('cbond', date) }
  expect(dailyRecommendations({ bonds, cbond }, mid, [], false, undefined, realRegistry).long[3]).toMatchObject({ state: '模拟', action: '只观察，等月底新名单公布后再核对。' })
  expect(dailyRecommendations({ bonds, cbond }, mid).long[3].state).toBe('待更新')
})

it('只有估值时两个入口均暂停新增，前推失败也不受正常估值影响', () => {
  const bonds = { ...market, latest:{ ...market.latest, pctPremium:30 } }
  const input = { now, market:bonds, capital:1_000_000, started:true, bought:['cash'] as const }
  const missing = dailyRecommendations({bonds}, now).long[3]
  expect(missing.state).toBe('待更新')
  expect(cbondTasks(input)[0].note).toContain(missing.action)
  const review = {key:'cbond', state:'failed', asOf:market.asOf, tracking:false, detail:'前推不成立'} as const
  const failed = dailyRecommendations({bonds}, now, [], false, {cbond:review}).long[3]
  expect(failed.state).toBe('暂缓')
  expect(cbondTasks({...input, review})[0].note).toContain(failed.action)
  expect(cbondTasks({...input, review, bought:['cbond']})[0].note).toContain('强赎与信用风险')
})
