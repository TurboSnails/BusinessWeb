// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { addLocalDays, buyGate, checklistSummary, COOLING_DAYS, COOLING_PREF_KEY, coolingStart, coolingStatus, coolingText, daysBetween, loadCoolingEnabled, saveCoolingEnabled, skipReasonProblem } from './cooling'
import { PRE_TRADE_CHECKS, type DecisionAction, type DecisionRecord } from './validation'

// 用本地时间构造，测试结果不随运行环境的时区变化
const local = (y: number, m: number, d: number, h = 12): Date => new Date(y, m - 1, d, h)
const rec = (action: DecisionAction, at: Date): DecisionRecord => ({ at: at.toISOString(), action, why: '理由', wrong: '条件', nextCheck: '2027-01-01' })

describe('冷静期起点', () => {
  it('取记录末尾连续「准备买入」里最早的一条；中间夹了别的动作就重新算', () => {
    const a = rec('plan-buy', local(2026, 11, 1))
    const b = rec('plan-buy', local(2026, 11, 2))
    expect(coolingStart([rec('watch', local(2026, 10, 1)), a, b])).toBe(a)
    expect(coolingStart([a, rec('hold', local(2026, 11, 2)), b])).toBe(b)
    expect(coolingStart([a, rec('buy', local(2026, 11, 5))])).toBeUndefined()
    expect(coolingStart([])).toBeUndefined()
    expect(coolingStart(undefined)).toBeUndefined()
  })
})

describe('冷静期剩余天数（本地日历日）', () => {
  const plan = [rec('plan-buy', local(2026, 12, 2, 23))] // 当天深夜记下也算第 0 天
  it(`记下当天还剩 ${COOLING_DAYS} 天，第 ${COOLING_DAYS} 天起可执行`, () => {
    expect(coolingStatus(plan, local(2026, 12, 2, 23))).toEqual({ state: 'cooling', since: '2026-12-02', readyOn: '2026-12-05', daysLeft: 3 })
    expect(coolingStatus(plan, local(2026, 12, 3, 0))).toMatchObject({ state: 'cooling', daysLeft: 2 })
    expect(coolingStatus(plan, local(2026, 12, 4, 23))).toMatchObject({ state: 'cooling', daysLeft: 1 })
    expect(coolingStatus(plan, local(2026, 12, 5, 0))).toEqual({ state: 'ready', since: '2026-12-02', readyOn: '2026-12-05' })
    expect(coolingStatus(plan, local(2027, 1, 1))).toMatchObject({ state: 'ready' })
  })
  it('跨月、跨年按日历日', () => {
    expect(coolingStatus([rec('plan-buy', local(2026, 12, 30))], local(2026, 12, 31))).toMatchObject({ readyOn: '2027-01-02', daysLeft: 2 })
    expect(addLocalDays('2028-02-27', 3)).toBe('2028-03-01')
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
  })
  it('没有准备买入、或时间无效时不在冷静期', () => {
    expect(coolingStatus([rec('watch', local(2026, 12, 1))], local(2026, 12, 2))).toEqual({ state: 'none' })
    expect(coolingStatus([{ ...rec('plan-buy', local(2026, 12, 1)), at: 'bad' }], local(2026, 12, 2))).toEqual({ state: 'none' })
  })
  it('文案：还剩 N 天（YYYY-MM-DD 起可执行）', () => {
    expect(coolingText(coolingStatus(plan, local(2026, 12, 3)))).toBe('冷静期：还剩 2 天（2026-12-05 起可执行）')
    expect(coolingText(coolingStatus(plan, local(2026, 12, 6)))).toBe('冷静期已满（2026-12-05 起可执行）')
    expect(coolingText({ state: 'none' })).toBe('')
  })
})

describe('记「买入」前的关口', () => {
  const plan = [rec('plan-buy', local(2026, 12, 2))]
  it('冷静期开启：没先记准备买入、或冷静期未满时要写跳过理由；满了放行', () => {
    expect(buyGate([], { enabled: true, now: local(2026, 12, 2) })).toMatchObject({ needsSkip: true, reason: 'no-plan' })
    expect(buyGate(plan, { enabled: true, now: local(2026, 12, 4) })).toMatchObject({ needsSkip: true, reason: 'cooling', status: { daysLeft: 1 } })
    expect(buyGate(plan, { enabled: true, now: local(2026, 12, 5) })).toMatchObject({ needsSkip: false, status: { state: 'ready' } })
  })
  it('冷静期关闭时一律放行', () => {
    expect(buyGate([], { enabled: false, now: local(2026, 12, 2) }).needsSkip).toBe(false)
    expect(buyGate(plan, { enabled: false, now: local(2026, 12, 2) }).needsSkip).toBe(false)
  })
  it('跳过必须写理由（去掉空白后至少 2 个字）', () => {
    expect(skipReasonProblem('')).toMatch(/理由/)
    expect(skipReasonProblem('   急 ')).toMatch(/理由/)
    expect(skipReasonProblem('财报后已复核')).toBeNull()
  })
})

describe('检查单与本机设置', () => {
  afterEach(() => localStorage.clear())
  it('检查单汇总按固定顺序列出没确认的项', () => {
    const s = checklistSummary(['exit', 'why'])
    expect(s).toMatchObject({ done: 2, total: PRE_TRADE_CHECKS.length })
    expect(s.missing).toEqual(PRE_TRADE_CHECKS.filter(c => c.id !== 'why' && c.id !== 'exit').map(c => c.text))
    expect(checklistSummary(undefined).done).toBe(0)
  })
  it('冷静期默认开启；关闭存在本机，再打开时删除设置', () => {
    localStorage.clear()
    expect(loadCoolingEnabled()).toBe(true)
    expect(saveCoolingEnabled(false)).toBe(true)
    expect(localStorage.getItem(COOLING_PREF_KEY)).toBe('off')
    expect(loadCoolingEnabled()).toBe(false)
    saveCoolingEnabled(true)
    expect(localStorage.getItem(COOLING_PREF_KEY)).toBeNull()
    expect(loadCoolingEnabled()).toBe(true)
  })
})
