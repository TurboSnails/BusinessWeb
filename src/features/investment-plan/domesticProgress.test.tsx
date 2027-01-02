import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDomesticProgress } from './domesticProgress'
import { DOMESTIC_CAPITAL, FALLBACK, holdQuote, longHoldProgress } from './ownerPlanDomestic'

const key = 'owner-plan-domestic-installments'
const month = (n: number) => '2027-' + String(n).padStart(2, '0')
const part = (n: number) => ({ month: month(n), capital: DOMESTIC_CAPITAL })
const today = '2027-10-01'

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(today + 'T08:00:00+08:00'))
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe('长期份额的分月记录', () => {
  it('3% 与 5% 边界按原始报价判定，跨月或已买时不复用旧价', () => {
    const decide = (close: number, day = '2027-04-01', date = day, months: number[] = []) =>
      holdQuote({ premium: close / 1 - 1, date }, day, longHoldProgress(day, false, DOMESTIC_CAPITAL, months.map(part)))
    expect(decide(1.03)).toBe('regular')
    expect(decide(1.0300001)).toBe('installment')
    expect(decide(1.05)).toBe('installment')
    expect(decide(1.0500001)).toBeNull()
    expect(decide(1.04, '2027-03-31')).toBeNull()
    expect(decide(1.04, '2027-04-01', '2027-03-31')).toBeNull()
    expect(decide(1.01, '2027-04-01', '2027-03-31')).toBeNull()
    expect(decide(1.01, '2027-04-02', '2027-04-01', [4])).toBeNull()
    expect(decide(1.04, '2027-05-06', '2027-05-06', [4])).toBe('installment')
  })
  it('按北京时间切月，未开始或未来月份不能登记，同页同步，跳过的月份不能补成两份', () => {
    vi.setSystemTime(new Date('2027-03-31T15:59:59Z'))
    const { result } = renderHook(useDomesticProgress)
    const second = renderHook(useDomesticProgress)
    act(() => result.current.toggleInstallment(month(4)))
    expect(result.current.installments).toEqual([])
    expect(result.current.holdProgress('2027-03-31').state).toBe('waiting')
    vi.setSystemTime(new Date('2027-03-31T16:00:00Z'))
    act(() => {
      result.current.toggleInstallment(month(3))
      result.current.toggleInstallment(month(5))
      result.current.toggleInstallment(month(4))
    })
    expect(second.result.current.installments).toEqual([part(4)])
    expect(second.result.current.started).toBe(true)
    expect(result.current.holdProgress('2027-04-30')).toMatchObject({ state: 'recorded', remaining: 5 })
    expect(result.current.holdProgress('2027-07-01')).toMatchObject({ state: 'eligible', remaining: 5 })
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual([part(4)])
  })

  it('六份记满即停，撤销一笔或勾选整份不改写其他月份', () => {
    const { result } = renderHook(useDomesticProgress)
    act(() => {
      for (const n of [6, 4, 8, 7, 5, 9, 10]) result.current.toggleInstallment(month(n))
    })
    expect(result.current.installments).toEqual([4, 5, 6, 7, 8, 9].map(part))
    expect(result.current.holdProgress(today)).toMatchObject({ state: 'complete', used: FALLBACK.parts, remaining: 0 })
    act(() => result.current.toggleInstallment(month(6)))
    expect(result.current.holdProgress(today)).toMatchObject({ state: 'eligible', remaining: 1 })
    act(() => result.current.toggle('hold'))
    expect(result.current.holdProgress(today).state).toBe('complete')
    act(() => result.current.toggle('hold'))
    expect(result.current.holdProgress(today)).toMatchObject({ state: 'eligible', used: 5 })
  })

  it('改动本金后暂停，回填原金额后恢复。其他购买记录不会清空旧版四宽基持仓', () => {
    localStorage.setItem('owner-plan-domestic-bought', '["broad"]')
    const { result, unmount } = renderHook(useDomesticProgress)
    act(() => {
      result.current.toggleInstallment(month(5))
      result.current.changeCapital('50')
      result.current.toggle('cbond')
      result.current.toggleInstallment(month(6))
    })
    expect(result.current.holdProgress(today).state).toBe('review')
    expect(result.current.installments).toEqual([part(5)])
    unmount()
    const next = renderHook(useDomesticProgress)
    expect(next.result.current.held).toHaveLength(4)
    expect(next.result.current.bought).toContain('cbond')
    expect(next.result.current.holdProgress(today).reason).toContain('本金')
    act(() => next.result.current.changeCapital('100'))
    expect(next.result.current.holdProgress(today).state).toBe('eligible')
  })

  it('其他标签页已登记同月时先同步，不会误作撤销', () => {
    const { result } = renderHook(useDomesticProgress)
    localStorage.setItem(key, JSON.stringify([part(10)]))
    act(() => result.current.toggleInstallment(month(10)))
    expect(result.current.holdProgress(today).state).toBe('recorded')
    localStorage.setItem(key, JSON.stringify([part(9)]))
    act(() => window.dispatchEvent(new StorageEvent('storage', { key })))
    expect(result.current.installments).toEqual([part(9)])
  })

  it('损坏记录不会按零份计算，只有明确重置后才备份和清空，其他本机记录保留', () => {
    const broken = '[unfinished'
    localStorage.setItem(key, broken)
    const { result } = renderHook(useDomesticProgress)
    act(() => {
      result.current.toggleInstallment(month(10))
      result.current.toggleHeld('510300')
    })
    expect(result.current.holdProgress(today).state).toBe('review')
    expect(localStorage.getItem(key)).toBe(broken)
    act(() => { expect(result.current.resetInstallments()).toBe(true) })
    expect(localStorage.getItem(key + '-backup-' + Date.now())).toBe(broken)
    expect(result.current.installments).toEqual([])
    expect(result.current.held).toEqual(['510300'])
  })

  it('无法写入存储时不会假装登记成功，也不覆盖其他页面已修复的记录', () => {
    const { result } = renderHook(useDomesticProgress)
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
    act(() => result.current.toggleInstallment(month(10)))
    expect(result.current.holdProgress(today).state).toBe('review')
    write.mockRestore()
    localStorage.setItem(key, JSON.stringify([part(9)]))
    act(() => { expect(result.current.resetInstallments()).toBe(false) })
    expect(result.current.installments).toEqual([part(9)])
  })

  it('日期、本金和份数异常时不能解锁下一份', () => {
    for (const values of [[part(3)], [part(11)], [part(13)], [part(4), part(4)],
      [{ month: month(4), capital: NaN }], [4, 5, 6, 7, 8, 9, 10].map(part)]) {
      expect(longHoldProgress(today, false, DOMESTIC_CAPITAL, values).state).toBe('review')
    }
    expect(longHoldProgress('2027-02-29', false, DOMESTIC_CAPITAL, []).state).toBe('review')
  })
})
