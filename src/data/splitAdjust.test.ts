import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Company } from './companies'
import { buildResolvedCompanies } from './companyShardBuild'
import { buildCompanyListPayload } from './companyListBuild'
import { applySplitAdjust, type SplitTable } from './splitAdjust'
import { isCheap } from '../features/signals/libraryPlain'

const price = (value: number) => ({ status: 'ok' as const, value, currency: 'USD' as const })
const sample = (over: Partial<Company> = {}): Company => ({
  market: 'us', code: 'AAA', name: '样例', metrics: [['价格锚点', '$800']], asOf: '2026-10-07 研究；价格 800', discipline: { zone: '≤$600' },
  scenarios: [['悲观', 400], ['基准', 1000], ['乐观', 1600]].map(([name, v]) => ({ name: String(name), assumption: '', multiple: '每股 40 × 25', price: price(Number(v)), change: '', trigger: '' })), ...over,
} as unknown as Company)
const table: SplitTable = { 'us:AAA': [['2026-10-01', 2], ['2026-11-20', 8]] }

describe('旧情景价按拆股折算', () => {
  it('只折算研究日之后的拆股，并写明除以几；重复套用不变', () => {
    const out = applySplitAdjust(sample(), '2026-12-23', table)
    expect(out.scenarios!.map(s => s.price.value)).toEqual([50, 125, 200])
    expect(out.metrics[0]).toEqual(['拆股折算', '2026-11-20 起 1 股变成 8 股，三个情景价已除以 8。正文里的每股数和价格仍是拆股前的'])
    expect(out.scenarios![0].multiple).toContain('价格已除以 8')
    expect(out.discipline!.zone).toContain('现在要除以 8')
    expect(applySplitAdjust(out, '2026-12-23', table)).toBe(out)
  })

  it('还没除权、研究写在拆股以后、没有拆股的都原样返回', () => {
    for (const [c, day] of [[sample(), '2026-11-19'], [sample({ asOf: '2026-12-24 复核' }), '2026-12-23'], [sample({ code: 'BBB' }), '2026-12-23']] as const) expect(applySplitAdjust(c, day, table)).toBe(c)
  })
})

describe('公司库真实数据', () => {
  const read = async (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'))
  let list: Awaited<ReturnType<typeof buildCompanyListPayload>>['companies']
  beforeAll(async () => { list = (await buildCompanyListPayload('cn', read)).companies }, 60_000)

  it('东芯股份 12-26 已按转增后的股数重估：不再重复除以 1.49；公司页的伯特利仍按送股折算', async () => {
    const pages = await buildResolvedCompanies('cn', read, ['688110', '603596'])
    expect(pages.get('688110')!.scenarios!.map(s => s.price.value)).toEqual([11.55, 26.28, 72])
    expect(pages.get('688110')!.metrics.some(([k]) => k === '拆股折算')).toBe(false)
    expect(pages.get('603596')!.scenarios!.map(s => s.price.value)).toEqual([12.48, 24.15, 35])
  })

  it('名单和公司页用同一套情景：伯特利不再被送股前的旧情景误列成便宜', () => {
    const c = list.find(x => x.code === '603596')!
    expect(c.scenarios!.map(s => s.price.value)).toEqual([12.48, 24.15, 35])
    expect(isCheap(c)).toBe(false)
  })
})
