import { describe, expect, it } from 'vitest'
import cn from '../../../../docs/research/factorlab-confirm-2026Q4/forward.json'
import hk from '../../../../docs/research/factorlab-confirm-2026Q4/forward-hk.json'
import { factorPairs } from '../../strategy-health/factorPairs'
import { factorForward, factorGauges } from './factorForward'
import { monthAfter, monthEnd } from './freshness'

const now = new Date('2027-03-06T00:00:00Z')
function months(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const month = monthAfter('2026-12', i)
    return { month, period_end: monthEnd(month), n_periods: i + 1, ret: 0, cum_mean: 0, nw_t: null, withdraw_trigger: false }
  })
}
function fixture() {
  return { ...cn, candidates: Object.fromEntries(Object.entries(cn.candidates).map(([key, c]) =>
    [key, { ...c, rows: months(3) }])) }
}

describe('中港因子前推按各自的预注册逐项核对', () => {
  it('首月宽限期内空账只等待，异常不能被当作等待', () => {
    const jan = new Date('2027-01-03')
    const candidate = hk.candidates.hk_vqs52
    const read = (last_error?: string) => factorForward({
      ...hk, candidates: { hk_vqs52: { ...candidate, rows: [], last_error } },
    }, 'hk', jan)
    expect(read().status).toBe('pending')
    expect(read('前推区尚无已完成调仓期').status).toBe('pending')
    expect(read('FileNotFoundError').status).toBe('broken')
    expect(read().checks).toHaveLength(1)
  })

  it('按共同记账月汇总，缺一个候选时不能被最新月份遮住', () => {
    const doc = fixture()
    const result = factorForward(doc, 'cn', now)
    expect(result.status).toBe('ok')
    expect(result.checks).toHaveLength(4)
    expect(result.accumulated).toContain('2027-02')
    expect(result.latest).toContain('前推撤下条件')
    doc.candidates.cn_sur.rows = months(1)
    const late = factorForward(doc, 'cn', now)
    expect(late.status).toBe('lagging')
    expect(late.accumulated).toContain('2026-12')
    expect(late.checks[1]).toMatchObject({ label: '营收惊喜', status: 'lagging', observed: '2026-12' })
    doc.candidates.cn_sur.rows = months(2)
    expect(factorForward(doc, 'cn', now).status).toBe('lagging')
    doc.candidates.cn_sur.rows = []
    expect(factorForward(doc, 'cn', now).status).toBe('broken')
  })

  it('只提示失败的候选，保留其他候选进度，不把错误原文给读者', () => {
    const doc = fixture()
    Object.assign(doc.candidates.cn_sue, { last_error: 'ValueError: /private/test' })
    const result = factorForward(doc, 'cn', now)
    expect(result.status).toBe('broken')
    expect(result.checks.map(c => c.status)).toEqual(['broken', 'ok', 'ok', 'ok'])
    expect(result.gauges).toHaveLength(3)
    expect(JSON.stringify(result)).not.toContain('private')
    const pair = factorPairs('factorlab-cn', doc, '2027-03-06')
    expect(pair.mode).toBe('invalid')
    expect(JSON.stringify(pair)).not.toContain('private')
  })

  it.each([
    { metric: 'tmu_ew' }, { prereg: 'other' }, { source_hash: 'other' }, { rows: [months(3)[1]] },
    { rows: [months(2)[0], months(2)[0]] }, { rows: months(4) }, { withdrawn: true },
    { rows: [{ ...months(1)[0], nw_t: '错' }] }, { rows: [{ ...months(1)[0], cum_mean: 1 }] },
  ])('逐项拒绝漂移的登记、未完月和错误的冻结记录 %#', change => {
    const doc = fixture()
    Object.assign(doc.candidates.cn_sue, change)
    const result = factorForward(doc, 'cn', now)
    expect(result.checks[0].status).toBe('broken')
    expect(result.gauges.some(g => g.label.includes('盈余惊喜'))).toBe(false)
  })

  it('缺失、额外候选或混入另一市场均不能显示正常', () => {
    const doc = fixture()
    const extra = { ...doc, candidates: { ...doc.candidates, unknown: doc.candidates.cn_sur } }
    expect(factorForward(extra, 'cn', now).status).toBe('broken')
    expect(factorForward(doc, 'hk', now).status).toBe('broken')
    delete doc.candidates.cn_multi4
    expect(factorForward(doc, 'cn', now).status).toBe('broken')
  })

  it('满 24 期后区分统计量缺失、等于边界和触发撤下', () => {
    const distance = (nw_t: number | null) => factorGauges({ x: { rows: [{ n_periods: 24, nw_t }] } })[0].distance
    expect(distance(null)).toContain('无法判定')
    expect(distance(-1)).toContain('等于')
    expect(distance(-1.0001)).toContain('应撤下')
    const doc = fixture()
    for (const c of Object.values(doc.candidates)) c.rows = months(24)
    const result = factorForward(doc, 'cn', new Date('2028-12-06'))
    expect(result.status).toBe('broken')
    expect(result.latest).toContain('无法判定')
  })
})
