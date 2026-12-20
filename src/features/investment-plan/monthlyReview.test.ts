import { describe, expect, it } from 'vitest'
import { exportCount } from '../invest-start/checks'
import { createEmptyPlan } from './types'
import { downgradePlanDocumentToV1, downgradePlanDocumentToV2, parsePlanDocument } from './validation'

const now = '2026-12-21T12:00:00.000Z'
const withInterval = (intervalMonths: number) => {
  const plan = createEmptyPlan(now, 'local-one')
  return { ...plan, review: { id: 'monthly', anchor: '2026-12-05', intervalMonths, mode: 'calendar-check-band-act', completedDates: ['2026-12-05'], calendarSequence: 0 } }
}

describe('每月检查日', () => {
  it('本机计划接受 1 / 3 / 6 个月，拒绝其他间隔', () => {
    for (const n of [1, 3, 6]) expect(parsePlanDocument(withInterval(n), '2026-12-21').ok).toBe(true)
    for (const n of [2, 12]) expect(parsePlanDocument(withInterval(n), '2026-12-21').ok).toBe(false)
  })

  it('完成日期必须落在每月序列上', () => {
    const bad = withInterval(1)
    bad.review.completedDates = ['2026-12-06']
    expect(parsePlanDocument(bad, '2026-12-21').ok).toBe(false)
  })

  it('每月检查日不能降级给只认季度和半年的旧客户端', () => {
    const parsed = parsePlanDocument(withInterval(1), '2026-12-21')
    if (!parsed.ok) throw new Error('fixture invalid')
    expect(downgradePlanDocumentToV2(parsed.value)).toEqual({ ok: false, reason: 'v3-only-data' })
    expect(downgradePlanDocumentToV1(parsed.value)).toEqual({ ok: false, reason: 'v3-only-data' })
  })

  it('日历导出：每月导 12 次，季度 8 次，半年 4 次', () => {
    expect(exportCount(1)).toBe(12)
    expect(exportCount(3)).toBe(8)
    expect(exportCount(6)).toBe(4)
  })
})
