// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { buildCompanyListPayload, LIST_MARKETS } from './companyListBuild'
import { parseCompanyListPayload, toListCompany, type CompanyListPayload } from './companyList'
import { loadCompaniesResult, type Company, type Market } from './companies'
import { researchStage } from '../features/signals/maturity'
import { ratingBucket } from '../features/signals/ratingBucket'
import { matchValuationFilter, valuationReliability, VALUATION_FILTERS } from '../features/company-valuation/model'
import { getValuationPresentation } from '../features/company-valuation/presentation'

const readJson = async (rel: string): Promise<unknown> => {
  try { return JSON.parse(readFileSync(resolve('public/data', rel), 'utf8')) } catch { return undefined }
}

const payloads: Partial<Record<Market, CompanyListPayload>> = {}
const full: Partial<Record<Market, Company[]>> = {}

beforeAll(async () => {
  // 运行时全量路径：public/data/{m}.json + company-valuations/{m}.json（与线上一致的合并与估值挂载）
  vi.stubGlobal('fetch', async (url: string) => {
    const rel = String(url).replace(/^.*?data\//, '')
    const data = await readJson(rel)
    return (data === undefined ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => data }) as Response
  })
  for (const m of LIST_MARKETS) {
    // 构建期载荷经过 JSON 序列化，和线上下载到的完全一样
    payloads[m] = JSON.parse(JSON.stringify(await buildCompanyListPayload(m, readJson)))
    const result = await loadCompaniesResult(m)
    expect(result.partial).toBe(false)
    full[m] = result.list
  }
}, 60_000)

describe('公司库精简列表载荷', () => {
  it.each(LIST_MARKETS.map(m => [m]))('%s：公司集合、顺序与列表字段与全量路径逐家一致', (m) => {
    const slim = parseCompanyListPayload(payloads[m], m)!
    expect(slim).not.toBeNull()
    expect(slim.map(c => c.code)).toEqual(full[m]!.map(c => c.code))
    expect(slim).toEqual(JSON.parse(JSON.stringify(full[m]!.map(toListCompany))))
  })

  it.each(LIST_MARKETS.map(m => [m]))('%s：成熟度、评级归档、估值格子与全部估值筛选的结果不变', (m) => {
    const slim = parseCompanyListPayload(payloads[m], m)!
    const filters = [...VALUATION_FILTERS.map(f => f.id), 'numeric', 'undated'] as const
    full[m]!.forEach((c, i) => {
      const s = slim[i]
      expect(researchStage(s)).toBe(researchStage(c))
      expect(ratingBucket(s.rating)).toBe(ratingBucket(c.rating))
      for (const f of filters) expect(matchValuationFilter(f, s.valuation, s.marketRefresh)).toBe(matchValuationFilter(f, c.valuation, c.marketRefresh))
      expect(!!s.valuation).toBe(!!c.valuation)
      if (c.valuation && s.valuation) {
        expect(getValuationPresentation(s.valuation, s.marketRefresh)).toEqual(getValuationPresentation(c.valuation, c.marketRefresh))
        const quote = (q: typeof s.marketRefresh) => (q?.tradability === 'unverified' ? undefined : q)
        expect(valuationReliability(s.valuation, quote(s.marketRefresh))).toEqual(valuationReliability(c.valuation, quote(c.marketRefresh)))
      }
      expect(s.marketRefresh?.checkedAt).toBe(c.marketRefresh?.checkedAt)
      expect(s.marketRefresh?.priceDate).toBe(c.marketRefresh?.priceDate)
    })
  })

  it('不带详情页字段，体积远小于全量公司 + 全量估值', () => {
    for (const m of LIST_MARKETS) {
      for (const c of payloads[m]!.companies as unknown as Record<string, unknown>[]) {
        for (const k of ['metrics', 'thesis', 'risk', 'next', 'pitfalls', 'segments', 'discipline', 'bullBear', 'profile']) expect(c[k]).toBeUndefined()
      }
    }
    const cnFull = readFileSync(resolve('public/data/cn.json'), 'utf8').length + readFileSync(resolve('public/data/company-valuations/cn.json'), 'utf8').length
    expect(JSON.stringify(payloads.cn).length).toBeLessThan(cnFull * 0.15)
  })

  it('载荷校验：数组、错市场、错版本、缺字段都不当作列表', () => {
    const ok = payloads.us!
    expect(parseCompanyListPayload(ok, 'us')).toHaveLength(ok.companies.length)
    expect(parseCompanyListPayload([], 'us')).toBeNull()
    expect(parseCompanyListPayload(full.us, 'us')).toBeNull()
    expect(parseCompanyListPayload({ ...ok, market: 'cn' }, 'us')).toBeNull()
    expect(parseCompanyListPayload({ ...ok, schemaVersion: 1 }, 'us')).toBeNull()
    // v1 的情景价是展示文本：即使版本号写对，字符串情景价也不当作列表（3.6）
    expect(parseCompanyListPayload({ ...ok, companies: [{ ...ok.companies[0], scenarios: [{ price: '9.3 元' }] }] }, 'us')).toBeNull()
    expect(parseCompanyListPayload({ ...ok, companies: [{ code: 'X' }] }, 'us')).toBeNull()
    expect(parseCompanyListPayload('<!doctype html>', 'us')).toBeNull()
  })
})
