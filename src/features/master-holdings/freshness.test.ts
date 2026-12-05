import { describe, expect, it } from 'vitest'
import { actionLabel, freshnessOf, quarterLabel } from './freshness'
import type { MasterEntry } from './types'

const base: MasterEntry = {
  slug: 'buffett',
  name: '巴菲特',
  group: 'value',
  filer: '伯克希尔',
  cik: '0001067983',
  status: 'ok',
  period: '2026-09-30',
  filedAt: '2026-11-16',
  accession: '0001067983-26-000001',
  edgarUrl: 'https://www.sec.gov/Archives/edgar/data/1067983/000106798326000001/',
  nextPeriod: '2026-12-31',
  nextDeadline: '2027-02-16',
  totalValue: 300_000_000_000,
  holdings: [],
  exits: [],
}

describe('freshnessOf', () => {
  it('截止日前为最新，截止后已检查为等待，漏检超 3 天为过期', () => {
    expect(freshnessOf(base, '2026-12-01T00:00:00Z', '2026-12-05').level).toBe('latest')
    expect(freshnessOf(base, '2027-02-17T06:00:00Z', '2027-02-18').level).toBe('awaiting')
    expect(freshnessOf(base, '2026-12-01T00:00:00Z', '2027-02-20').level).toBe('stale')
    expect(freshnessOf(base, '2026-12-01T00:00:00Z', '2026-12-05').daysSincePeriod).toBe(66)
  })

  it('截止日后三天宽限期内算等待，截止日当天检查过不再过期', () => {
    expect(freshnessOf(base, '2026-12-01T00:00:00Z', '2027-02-19').level).toBe('awaiting')
    expect(freshnessOf(base, '2027-02-16T00:00:00Z', '2027-02-20').level).toBe('awaiting')
  })

  it('没有报告期或下一期截止日时返回未知天数并等待更新', () => {
    const result = freshnessOf({ ...base, period: null, nextDeadline: null }, '2026-12-01T00:00:00Z', '2026-12-05')
    expect(result).toEqual({ level: 'awaiting', daysSincePeriod: null })
  })
})

describe('季度与动作标签', () => {
  it('报告期末日转季度', () => {
    expect(quarterLabel('2026-09-30')).toBe('2026Q3')
  })

  it('季度动作写成具体季度', () => {
    expect(actionLabel('2026-06-30', '2026-09-30', 'add')).toBe('2026Q2→Q3 加仓')
    expect(actionLabel('2026-06-30', '2026-09-30', 'trim')).toBe('2026Q2→Q3 减仓')
    expect(actionLabel('2026-09-30', '2026-12-31', 'add')).toBe('2026Q3→Q4 加仓')
    expect(actionLabel('2026-12-31', '2027-03-31', 'add')).toBe('2026Q4→2027Q1 加仓')
    expect(actionLabel('2026-06-30', '2026-09-30', 'new')).toBe('新进')
    expect(actionLabel('2026-06-30', '2026-09-30', 'hold')).toBe('持平')
  })

  it('机构自带的核验时间优先：单家核验失败、其他机构成功时不被整份数据的核验时间掩盖', () => {
    const failed = { ...base, checkedAt: '2026-12-05T10:00:00Z', checkStatus: 'failed' as const }
    expect(freshnessOf(failed, '2027-02-20T06:00:00Z', '2027-02-20').level).toBe('stale')
    expect(freshnessOf({ ...base, checkedAt: '2027-02-18T06:00:00Z' }, '2027-02-18T06:00:00Z', '2027-02-20').level).toBe('awaiting')
  })
})
