import { describe, expect, it } from 'vitest'
import { derive, FINAL, SINCE, type LimitdownInputs } from '../../../scripts/lib/limitdown-forward.mjs'
import { addDays, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { assess } from './health'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { limitdownDecisionIssue } from './limitdownDecision'

function record({ count = 10, throughFinal = false, loss = 0.003, overlap = false } = {}) {
  const inputs: LimitdownInputs = { readings: [], missing: [SINCE], closes: [[SINCE, 100]] }
  let close = 100
  let d: string = SINCE
  for (let i = 1; i <= 260 || (throughFinal && d < FINAL); i++) {
    do { d = addDays(d, 1) } while (!isTradingDay('cn', d))
    const gap = (i - 1) % 25
    const event = i <= count * 25
    const trigger = event && (gap === 0 || (overlap && gap === 2))
    if (event && gap >= 2 && gap <= 21) close *= 1 - loss
    inputs.readings.push([d, trigger ? 0.05 : 0, trigger ? 250 : 0, 5000, trigger ? 1 : 0, null])
    inputs.closes.push([d, close])
  }
  return { since: SINCE, asOf: d, ...inputs, ...derive(inputs) }
}

describe('L-087 的前推判定证据', () => {
  it('已核验的终期描述覆盖周末截止日，不发正式失效提醒', () => {
    const item = MONITOR_RECORDS.find(r => r.sources[0] === 'limitdown')!
    const data = {...record({count: 9, throughFinal: true}), ledger:'L-087', status:'complete'}
    const row = assess(item, {limitdown: {data}}, new Date(data.asOf + 'T12:00Z'))
    expect(row).toMatchObject({problem: false, review: false, results: [], failed: false})
    expect(row.due).toBeUndefined()
  })

  it('接受第十个独立窗口闭合时的判定，重叠触发只顺延半仓', () => {
    const data = record({ overlap: true })
    expect(data.decision).toMatchObject({ kind: 'first', verdict: '前推确认', events: 10 })
    expect(data.events[9]).toMatchObject({ triggers: 2, days: 22, restored: data.decision?.date })
    expect(limitdownDecisionIssue(data, data.asOf)).toBeNull()
  })

  it('拒绝拿重复窗口、重叠窗口或篡改窗口收益凑判定证据', () => {
    const data = record()
    const last = data.events[9]
    for (const fake of [data.events[0], { ...last, start: data.events[8].end }, { ...last, strategyReturn: 0.5 }]) {
      expect(limitdownDecisionIssue({ ...data, events: [...data.events.slice(0, 9), fake] }, data.asOf)).toMatch(/窗口/)
    }
  })

  it('拒绝用缺少恢复满仓日收盘的第十窗或只给汇总来判定', () => {
    const data = record()
    const closes = data.closes.filter(([day]) => day !== data.events[9].restored)
    expect(limitdownDecisionIssue({ ...data, closes, ...derive({ ...data, closes }), decision: data.decision }, data.asOf)).toMatch(/判定时点/)
    expect(limitdownDecisionIssue({ ...data, readings: undefined }, data.asOf)).toMatch(/缺少/)
    expect(limitdownDecisionIssue({ ...data, daily: undefined }, data.asOf)).toMatch(/缺少/)
  })

  it('拒绝重复读数、冲突的漏记、非法日期、读数和日收益错配', () => {
    const data = record()
    const [first, ...other] = data.readings
    expect(limitdownDecisionIssue({ ...data, readings: [first, ...data.readings] }, data.asOf)).toMatch(/日期/)
    expect(limitdownDecisionIssue({ ...data, missing: [...data.missing, first[0]] }, data.asOf)).toMatch(/日期/)
    expect(limitdownDecisionIssue({ ...data, readings: [['2026-12-32', ...first.slice(1)], ...other] }, data.asOf)).toMatch(/日期/)
    expect(limitdownDecisionIssue({ ...data, readings: [[first[0], 0, ...first.slice(2)], ...other] }, data.asOf)).toMatch(/读数/)
    expect(limitdownDecisionIssue({ ...data, daily: data.daily.slice(1) }, data.asOf)).toMatch(/逐日账/)
  })

  it('已知交易日被整天删掉时，重写派生数据也不能补足证据', () => {
    const data = record()
    const omitted = '2026-12-03'
    const readings = data.readings.filter(([day]) => day !== omitted)
    const closes = data.closes.filter(([day]) => day !== omitted)
    const recalculated = derive({ readings, missing: data.missing, closes })
    expect(limitdownDecisionIssue({ ...data, readings, closes, ...recalculated }, data.asOf)).toMatch(/交易日/)
  })

  it('拒绝超前、延后、计数错配、门槛错配和伪造的判词', () => {
    const data = record()
    for (const patch of [{ date: data.asOf }, { date: '2027-99-99' }, { events: 11 }, { E1: false }, { verdict: '前推不成立' }, { stats: { through: data.decision?.date } }]) {
      expect(limitdownDecisionIssue({ ...data, decision: { ...data.decision, ...patch } }, data.asOf)).toBeTruthy()
    }
    expect(limitdownDecisionIssue(data, addDays(data.decision!.date, -1))).toMatch(/日期/)
    expect(limitdownDecisionIssue({ ...data, closes: [...data.closes, ['2028-01-05', 100]] }, data.asOf)).toMatch(/日期/)
    expect(limitdownDecisionIssue({ ...data, decision: { ...data.decision, first: data.decision } }, data.asOf)).toMatch(/重复/)
  })

  it('接受终期判定在截止日前最近的已记交易日，并校验内含的首次判定', () => {
    const data = record({ throughFinal: true, loss: 0.00025 })
    expect(data.decision).toMatchObject({ kind: 'final', verdict: '前推未能判定', date: '2036-11-28', first: { kind: 'first', verdict: '不确定' } })
    expect(limitdownDecisionIssue(data, data.asOf)).toBeNull()
    expect(limitdownDecisionIssue({ ...data, decision: { ...data.decision, first: null } }, data.asOf)).toMatch(/首次/)
    expect(limitdownDecisionIssue(data, data.decision!.date)).toMatch(/终期/)
  })

  it('终期窗口不足的记录可以描述，伪造结论或提前宣告不足会被拒绝', () => {
    const data = record({ count: 9, throughFinal: true })
    expect(data.decision).toMatchObject({ kind: 'final', verdict: '窗口不足 10 次，只描述不判定', first: null, events: 9 })
    expect(limitdownDecisionIssue(data, data.asOf)).toBeNull()
    expect(limitdownDecisionIssue({ ...data, decision: { ...data.decision, verdict: '前推确认' } }, data.asOf)).toMatch(/判词/)
    const early = record({ count: 9 })
    expect(limitdownDecisionIssue({ ...early, decision: data.decision }, early.asOf)).toBeTruthy()
  })

  it('首次已经确认或否定时，终期仍保留首次判定', () => {
    for (const loss of [0.003, -0.003]) {
      const data = record({ throughFinal: true, loss })
      expect(data.decision?.verdict).toBe(loss > 0 ? '前推确认' : '前推不成立')
      expect(limitdownDecisionIssue(data, data.asOf)).toBeNull()
      expect(limitdownDecisionIssue({ ...data, decision: { ...data.decision, kind: 'final' } }, data.asOf)).toMatch(/时点/)
    }
  })

  it('终期之后闭合的第十个窗口不改变终期描述，拒绝伪造的迟到首判', () => {
    const data = record({ count: 9, throughFinal: true })
    const { readings, missing, closes } = data
    let day = data.asOf
    let close = closes.at(-1)![1]
    for (let i = 0; i <= 22; i++) {
      do { day = addDays(day, 1) } while (!isTradingDay('cn', day))
      if (i >= 2 && i <= 21) close *= 0.997
      readings.push([day, i === 0 ? 0.05 : 0, i === 0 ? 250 : 0, 5000, i === 0 ? 1 : 0, null])
      closes.push([day, close])
    }
    const replay = derive({ readings, missing, closes })
    expect(replay.events[9]).toMatchObject({ status: 'closed', restored: day })
    expect(replay.decision).toEqual(data.decision)
    const updated = { ...data, ...replay, asOf: day }
    expect(limitdownDecisionIssue(updated, day)).toBeNull()
    const fabricated = { ...replay.decision, kind: 'first', date: day, events: 10, verdict: '前推确认' }
    expect(limitdownDecisionIssue({ ...updated, decision: fabricated }, day)).toMatch(/日期/)
  })
})
