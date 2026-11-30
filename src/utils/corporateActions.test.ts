import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { corporateActionFor, corporateActionsSchema, splitFactor } from './corporateActions'

describe('corporate-actions.json 前端读取', () => {
  it('仓库数据通过结构校验，旧市场代码能映射到证券主键', () => {
    const raw = JSON.parse(readFileSync(new URL('../../public/data/corporate-actions.json', import.meta.url), 'utf8')) as Record<string, unknown>
    const parsed = corporateActionsSchema.safeParse(raw)
    expect(parsed.success).toBe(true)
    if (!parsed.success) return
    expect(parsed.data.coverage.universe).toBe(1661)
    expect(Object.keys(parsed.data.securities)).toHaveLength(1661)
    expect(corporateActionFor(parsed.data, { market: 'ndx', code: 'NVDA' })).toBe(parsed.data.securities['US.NVDA'])
    expect(corporateActionFor(parsed.data, { market: 'hk', code: '700' })).toBe(parsed.data.securities['HK.00700'])
    expect(corporateActionFor(parsed.data, { market: 'cn', code: '600519' })).toBe(parsed.data.securities['CN.SH.600519'])
  })

  it('读取方可复用拆股系数，且不虚构缺失证券', () => {
    const entry = { ccy: 'USD', s: [['2024-06-10', 10, 1]] as [string, number, number][], d: [], ttm: 0, checkedAt: '2026-11-30' }
    const table = { securities: { 'US.TEST': entry } }
    expect(splitFactor(corporateActionFor(table, { market: 'us', code: 'TEST' }), '2024-06-09')).toBe(10)
    expect(corporateActionFor(table, { market: 'us', code: 'NONE' })).toBeNull()
  })
})
