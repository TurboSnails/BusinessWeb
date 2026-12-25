import { beforeAll, describe, expect, it } from 'vitest'
import { resolveMarket } from './companyCore'
import { loadCompanyDetails } from './companyDetails'
import { parseDetails } from './detailParser'
import { ndxDetails } from './details/ndx'
import type { Company } from './companies'

const CODES = ['ALNY', 'ALAB', 'CCEP', 'CRWV', 'FER', 'MSTR', 'NBIS', 'RKLB', 'TRI'] as const

describe('detailParser nx→next 累积', () => {
  it('多行 nx 按顺序写入 next，不影响其他键', () => {
    const parsed = parseDetails(`
@ndx:TEST
t: 假设甲
t: 假设乙
nx: 核查一
nx: 核查二
rt: 观察
`)
    expect(parsed['ndx:TEST']).toMatchObject({
      thesis: ['假设甲', '假设乙'],
      next: ['核查一', '核查二'],
      rating: '观察',
    })
  })
})

describe('ndx 九家手工研究页 thesis/next 真实合并', () => {
  let details: Awaited<ReturnType<typeof loadCompanyDetails>>
  let companies: Company[]

  beforeAll(async () => {
    details = await loadCompanyDetails('ndx')
    const { base } = await resolveMarket('ndx')
    companies = base
  })

  it('每家公司至少有两条研究假设和一条后续核查问题', () => {
    const parsed = parseDetails(ndxDetails)
    for (const code of CODES) {
      const row = parsed[`ndx:${code}`]
      expect(row.thesis?.length, code).toBeGreaterThanOrEqual(2)
      expect(row.next?.length, code).toBeGreaterThanOrEqual(1)
      for (const line of row.next ?? []) {
        expect(line.trim(), code).not.toBe('')
        expect(line, code).not.toMatch(/买入|卖出|加仓建议/)
      }
    }
  })

  it('loadCompanyDetails + resolveMarket 合并后其余一家 thesis/next 非空，且不改评级与三情景价', () => {
    for (const code of CODES) {
      if (['RKLB', 'ALNY', 'CRWV', 'NBIS', 'ALAB', 'MSTR', 'FER', 'TRI'].includes(code)) continue // 按三季报重建过情景：RKLB 见 holdingReviews.test.ts，ALNY 见 priorityReviews.test.ts，其余六家见 laterReviews.test.ts
      const key = `ndx:${code}`
      const fromDetails = details[key]
      const company = companies.find(c => c.code === code)!
      expect(fromDetails.thesis, key).toEqual(company.thesis)
      expect(fromDetails.next, key).toEqual(company.next)
      expect(company.rating, code).toBe(fromDetails.rating)
      // 更新报价时会重算涨跌幅、标注原假设，三档情景价保持不变。
      expect(company.scenarios?.map(s => s.price), code).toEqual(fromDetails.scenarios?.map(s => s.price))
      expect(company.scenarios, code).toHaveLength(3)
    }
  })
})
