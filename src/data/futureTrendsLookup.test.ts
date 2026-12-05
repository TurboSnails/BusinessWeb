import { describe, expect, it } from 'vitest'
import { RESEARCH_LOOKUP, lookupResearchForCompany, lookupResearchPath } from './futureTrendsLookup'
import { RESEARCH_INDEX, researchForCode, researchForCompany, researchPath } from './futureTrendsResearch'

// 精简查找索引（?lookup，vite-plugins/slimJson.mjs）必须与完整索引给出同一家公司、同一链接和评级。
describe('主题研究精简查找索引', () => {
  it('只含查找字段（瘦身规则生效），条目与完整索引一一对应', () => {
    expect(RESEARCH_LOOKUP).toHaveLength(RESEARCH_INDEX.length)
    for (const x of RESEARCH_LOOKUP) expect(Object.keys(x).sort()).toEqual(['code', 'id', 'key', 'name', 'rating'])
  })

  it('每一家：按名称 + 代码查到的公司、链接、评级与完整索引一致', () => {
    for (const full of RESEARCH_INDEX) {
      const a = lookupResearchForCompany(full.name, full.code)
      const b = researchForCompany(full.name, full.code)
      expect(a?.key, full.key).toBe(b?.key)
      expect(a?.rating).toBe(b?.rating)
      expect(lookupResearchPath(full.key)).toBe(researchPath(full.key))
    }
  })

  it('只按代码（名称对不上）也一致：主代码取斜杠、括号前', () => {
    for (const full of RESEARCH_INDEX.slice(0, 80)) {
      expect(lookupResearchForCompany('（不存在的名称）', full.code)?.key).toBe(researchForCode(full.code)?.key)
    }
    expect(lookupResearchForCompany('（不存在的名称）', 'NOPE')).toBeUndefined()
  })
})
