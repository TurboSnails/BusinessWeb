import { describe, expect, it } from 'vitest'
import { bondLedger, bondRecord } from '../strategy-health/cbondDecision.fixtures'
import { erpRecord } from '../strategy-health/erpRsrsDecision.fixtures'
import { monthly, refill } from '../strategy-health/managedDecisions.fixtures'
import { forwardEvidence, type ForwardKey } from './forwardEvidence'

const check = (key: ForwardKey, input: object, day: string) => {
  const now = new Date(day + 'T14:00:00Z')
  const us = ['refill', 'turbMf', 'l077k2'].includes(key)
  const file = { ...input, schemaVersion: 1, source: [{ id: 'test', url: null, fetchedAt: null }],
    calendar: us ? 'us' : 'cn', frequency: us ? 'monthly' : 'daily',
    expectedLagDays: us ? 45 : 3, units: {}, currency: null, generatedAt: now.toISOString() }
  return forwardEvidence(key, file, now)
}

describe('前推证据与建议', () => {
  it('首个回补段否决后立即拦截，保留管理期货的待判进度', () => {
    const ledger = refill([0], [0])
    const result = check('refill', ledger, '2027-07-06')
    expect(result).toMatchObject({state: 'failed', tracking: true})
    expect(result.detail).toMatch(/2026-12-31 谷底回补 · 前推不成立/)
    expect(check('refill', ledger, '2028-07-06').state).toBe('failed')
  })
  it('最新一行也必须符合冻结档位，即便尚无收益月且三腿之和仍是 1', () => {
    const ledger = refill([], [], 0)
    expect(check('refill', ledger, '2026-12-18').state).toBe('pending')
    ledger.readings.at(-1)!.tierStatus = 'estimate'
    expect(check('refill', ledger, '2026-12-18').state).toBe('invalid')
    ledger.readings.at(-1)!.tierStatus = 'official'
    ledger.readings.at(-1)!.next!.R2 = {eq: 1, mf: 0, cash: 0}
    expect(check('refill', ledger, '2026-12-18')).toMatchObject({state:'invalid', detail:expect.stringContaining('目标')})
  })
  it('不确定仍待终判，不能仅凭一个分项就升级整条策略', () => {
    expect(check('l077k2', monthly('l077k2', 36), '2030-01-04')).toMatchObject({state: 'pending', tracking: true, detail: expect.stringContaining('等待终判')})
    expect(check('refill', refill([], [], 36), '2029-12-06')).toMatchObject({state: 'pending', tracking: true, detail: expect.stringContaining('另一分项')})
  })
  it('只描述、正式确认、已到期判词缺失和伪造判词分别处理', () => {
    const date = '2029-12-03'
    const ledger = bondRecord('cbond', date)
    expect(check('cbond', ledger, date)).toMatchObject({state:'confirmed', tracking:false})
    expect(check('cbond', {...ledger, decision:null}, date).state).toBe('invalid')
    expect(check('cbond', {...ledger, decision:{...ledger.decision, verdict:'前推不成立'}}, date).state).toBe('invalid')
    expect(check('cbond', ledger, '2030-02-04').state).toBe('invalid')
    expect(check('erpRsrs', erpRecord('2029-12-10', true, true), '2029-12-10')).toMatchObject({state:'limited', tracking:false})
  })
})

it('判定前也核对双低名单、现金利率和交易日覆盖，首份名单尚未成交可正常等待', () => {
  const day = '2026-12-31'
  for (const key of ['cbond', 'cbondBsdl'] as const) {
    const data = bondLedger(key, day)
    expect(check(key, data, day)).toMatchObject({state:'pending', tracking:true})
    const latest = data.rankings.at(-1)!
    expect(check(key, {...data, params:{...data.params, cashAnnual:0}}, day).state).toBe('invalid')
    expect(check(key, {...data, rankings:[...data.rankings.slice(0,-1), {...latest, picks:[['fake']]}]}, day).state).toBe('invalid')
    expect(check(key, {...data, rankings:[{...latest, recordedAt:'2027-01-03T11:00:00Z'}]}, day).state).toBe('invalid')
  }
  const data = bondLedger('cbond', day)
  for (const field of ['holdings', 'periods']) {
    expect(check('cbond', { ...data, [field]: [] }, day)).toMatchObject({
      state: 'invalid', detail: expect.stringContaining('持仓或分期'),
    })
  }
  const gap = {
    prices:data.prices.filter(row => row[0] !== '2026-12-04'),
    daily:data.daily.filter(row => row[0] !== '2026-12-04'),
    index:data.index.filter(row => row[0] !== '2026-12-04'),
  }
  expect(check('cbond', {...data, ...gap}, day).state).toBe('invalid')
})
