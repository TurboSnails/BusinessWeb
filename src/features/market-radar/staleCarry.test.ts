import { describe, expect, it } from 'vitest'
import { indicatorStatusMark, staleCarryText, staleLimitDays, staleLimitForInput } from './staleCarry'
import { statusLabel } from './labels'

describe('staleCarry', () => {
  it('计分项超期给出沿用文案；只展示项仍走原滞后文案', () => {
    expect(staleLimitDays('breadth', 'monthly')).toBe(100)
    expect(staleLimitDays('epsYoy', 'quarterly')).toBe(200)
    expect(staleLimitDays('pe', 'monthly')).toBe(75)
    expect(staleLimitForInput({ label: '行业宽度（10 个月均线）', frequency: 'monthly' })).toBe(100)

    expect(staleCarryText({
      inScore: true, status: 'stale', ageDays: 110, id: 'breadth', frequency: 'monthly',
    })).toBe('已过期仍沿用 110 天（最长沿用 100 天）')

    expect(staleCarryText({
      inScore: false, status: 'stale', ageDays: 110, id: 'hy', frequency: 'daily',
    })).toBeNull()

    expect(indicatorStatusMark(
      { inScore: true, status: 'stale', ageDays: 90, id: 'pe', frequency: 'monthly' },
      statusLabel,
    )).toBe('已过期仍沿用 90 天（最长沿用 75 天）')

    expect(indicatorStatusMark(
      { inScore: false, status: 'stale', ageDays: 35, id: 'hy', frequency: 'daily' },
      statusLabel,
    )).toBe('滞后 35 天')
  })
})
