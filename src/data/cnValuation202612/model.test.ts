import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildResolvedCompanies } from '../companyShardBuild'
import { buildCompanyListPayload } from '../companyListBuild'
import { applyReview, byCode, reportPath, reviewValuation, rolling } from './model'
import { reviews } from './records'

const read = async (file: string) => JSON.parse(readFileSync('public/data/' + file, 'utf8'))
const codes = '000333 000831 002195 002304 002624 300059 300115 300142 300339 301236 600010 600157 600515 600688 600977 600985 601128 601360 601698 603341 603688 688166 688322 688347 688568'.split(' ')

describe('三季报估值与供应商分母复核', () => {
  it('对齐按代码加载的详情、列表、两种估值、原件和价格刷新', async () => {
    expect(reviews.map(r => r.code).sort()).toEqual(codes)
    const all = await buildResolvedCompanies('cn', read, codes)
    const list = await buildCompanyListPayload('cn', read)
    for (const r of reviews) {
      const html = readFileSync('public/' + reportPath(r).split('#')[0], 'utf8')
      const c = all.get(r.code)!
      // 常熟银行、东方财富、华虹 A 股 12-25 又重算过，页面换成新的，这一份留作存档
      if (['601128', '300059', '688347'].includes(r.code)) { expect(c.previousReport).toBe(reportPath(r)); continue }
      expect(applyReview(c)).toBe(c)
      expect(applyReview({ ...c, market: 'hk' }).scenarios).toBe(c.scenarios)
      expect(c.researchReport).toBe(reportPath(r))
      expect(html).toContain('id="cn-' + r.code + '"')
      expect(r.sources.slice(0, 3).map(s => s.id)).toEqual(['annual', 'prior', 'latest'])
      for (const s of r.sources) {
        expect(new URL(s.url).hostname).toBe('static.cninfo.com.cn')
        expect(html).toContain(s.url)
      }
      expect(r.primary.method).not.toEqual(r.check.method)
      const v = reviewValuation(c, c.marketRefresh!.priceDate)!
      for (const model of [r.primary, r.check]) {
        const values = v.methods.find(x => x.name === model.method)!.values!
        values.forEach((p, i) => expect(Math.abs(p - model.totals[i] / r.shares * model.multiples[i])).toBeLessThan(.005001))
      }
      expect(v.value).toMatchObject({ kind: 'future', date: '2027-12-31' })
      expect(c.scenarios?.map(x => x.price.value)).toEqual(v.methods[0].values)
      expect(list.companies.find(x => x.code === r.code)?.valuation?.value).toEqual(v.value)
      const next = reviewValuation({ ...c, marketRefresh: { ...c.marketRefresh!, price: c.marketRefresh!.price * 2 } }, v.asOf)!
      expect(next.value).toEqual(v.value)
      expect(next.expectations).not.toEqual(v.expectations)
      expect(reviewValuation(c, '2027-12-31')?.value).toBeNull()
    }
  })

  it('区分亏损、微利、同控并表和库存股，保留小数到计算最后一步', () => {
    expect(rolling(byCode.get('301236')!)!.net).toBeLessThan(0)
    expect(rolling(byCode.get('002304')!)!.perShare).toBeCloseTo(.0411, 4)
    expect(rolling(byCode.get('600688')!)!.net).toBeCloseTo(.83708, 5)
    expect(rolling(byCode.get('688347')!)).toBeNull()
    expect(byCode.get('688347')!.shares).toBe((657524217 + 1329978402) / 1e8)
    expect(byCode.get('603341')!.shares).toBe((522202644 - 12368293 - 2287500) / 1e8)
    expect(byCode.get('688322')!.shares).toBe((412834732 + 70000) / 1e8)
    expect(byCode.get('601128')!.shares).toBe(3648180954 / 1e8)
    expect(byCode.get('000333')!.shares).toBe((6831270310 + 650848500) / 1e8)
    expect(rolling(byCode.get('000333')!)!.core).toBeCloseTo(329.15123, 5)
  })
})
