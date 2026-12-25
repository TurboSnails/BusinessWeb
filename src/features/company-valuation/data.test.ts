import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseValuationDocument } from './model'
import type { CompanyValuation } from './model'
import type { Market } from '../../data/companies'
import { bigRows } from '../../data/coverage202612/priorityBig'
import { eventRows } from '../../data/coverage202612/priorityEvent'
import { hk2Rows } from '../../data/coverage202612/priorityHk2'
import { poolRows } from '../../data/coverage202612/priorityPool'
import { finRows } from '../../data/coverage202612/priorityFin'
import { condRows } from '../../data/coverage202612/priorityCond'
import { leadRows } from '../../data/coverage202612/priorityLead'
import { plainRows } from '../../data/coverage202612/priorityPlain2'
import { radarRows } from '../../data/coverage202612/priorityRadarRows'
import { blueRows } from '../../data/coverage202612/priorityBlueRows'
import { lastRows } from '../../data/coverage202612/priorityLastRows'
import { laterRows } from '../../data/coverage202612/laterBatches'
import { hkRows } from '../../data/coverage202612/priorityHk'

describe('全公司估值交付数据', () => {
  for (const market of ['us', 'cn', 'hk', 'adr', 'ndx'] as Market[]) {
    it(`${market} 覆盖冻结清单每个证券，浏览器可解析且来源可追溯`, () => {
      const universe = JSON.parse(readFileSync(`public/research/comprehensive-valuation-2026-10-22/universe-${market}.json`, 'utf8')) as { market: Market; code: string }[]
      const document = JSON.parse(readFileSync(`public/data/company-valuations/${market}.json`, 'utf8')) as { records: CompanyValuation[] }
      const records = parseValuationDocument(document, market)
      // 覆盖层按当前研究池重建（scripts/rebuild-company-valuations.mjs，2026-11-21 起）：冻结清单里的每个证券都要在，
      // 研究池扩容（如 2026-11-27 补入恒指/恒科成分）后可以多于冻结清单，但浏览器必须能解析每一条
      // 纳指新增里后来进入标普500 的公司（HONA）归 us 分组，不再在 ndx 重复一条（docs/TODO-投资工具优化.md 3.1）
      const movedToUs = market === 'ndx'
        ? parseValuationDocument(JSON.parse(readFileSync('public/data/company-valuations/us.json', 'utf8')), 'us')
        : new Map<string, CompanyValuation>()
      // 冻结后因被收购退市、已移出研究池的证券（证券主数据 status: inactive，如 2026-10/11 的 WBD、KVUE）不再要求覆盖
      const masterMarket = market === 'cn' ? 'CN' : market === 'hk' ? 'HK' : 'US'
      const inactive = new Set((JSON.parse(readFileSync('public/data/security-master.json', 'utf8')) as { records: { market: string; code: string; status?: string }[] }).records
        .filter(s => s.status === 'inactive' && s.market === masterMarket).map(s => s.code))
      const frozen = universe.filter(r => !(movedToUs.has(r.code) && !records.has(r.code)) && !(inactive.has(r.code) && !records.has(r.code)))
      if (market === 'ndx') expect(universe.filter(r => !frozen.includes(r)).map(r => r.code)).toEqual(['HONA'])
      expect(records.size).toBe(document.records.length)
      expect(records.size).toBeGreaterThanOrEqual(frozen.length)
      for (const r of frozen) expect(records.has(r.code), `${market}:${r.code}`).toBe(true)
      for (const r of records.values()) {
        expect(r.price.currency).toBe(r.currency)
        expect(r.review.mode === 'programmatic' && r.status === 'reviewed').toBe(false)
        if (r.status === 'insufficient') { expect(r.value).toBeNull(); expect(r.missing.length).toBeGreaterThan(0) }
        if (r.value) expect(r.methods.find(m => m.name === r.value!.primaryMethod)?.values).toEqual([r.value.low, r.value.base, r.value.high])
        // Recalculate disclosed inputs independently of the generators. In
        // particular, an old scenario price must not acquire a new EPS label.
        for (const method of r.methods) {
          if (!method.values) continue
          const inputs = method.inputs
          if (Array.isArray(inputs.totals)) {
            expect(r.currency).toBe('CNY')
            expect(inputs.fiscalYear).toBe(2027)
            expect(inputs.shares).toBeGreaterThan(0)
            const multiples = inputs.multiples as number[]
            const totals = inputs.totals
            expect(totals).toHaveLength(3)
            expect(multiples).toHaveLength(3)
            method.values.forEach((v, i) => {
              expect(Math.abs(v - totals[i] / Number(inputs.shares) * multiples[i]), r.key).toBeLessThanOrEqual(.005001)
            })
            continue
          }
          // 逐家建模的每股数值仍用报表币，独立核对预测财年、报价换算和三档价。
          if (Array.isArray(inputs.perShare)) {
            expect(['PE', 'PS', 'PB']).toContain(method.name)
            // 取最接近 2027 年底的财年。OKTA、MRVL、NVDA 的 2028 财年都在 2028 年 1 月底结束（MRVL 为 2027-02 至 2028-01），赛富时、欧特克、Workday、沃尔玛也在 1 月底，美敦力在 4 月底，甲骨文在 5 月底，好未来在 2 月底、印孚瑟斯在 3 月底
            const fiscalYears: Record<string, string> = { 'us:OKTA': 'FY2028', 'us:MRVL': 'FY2028', 'us:NVDA': 'FY2028', 'us:MDT': 'FY2028', 'us:CRM': 'FY2028', 'us:ADSK': 'FY2028', 'us:WDAY': 'FY2028', 'us:ORCL': 'FY2028', 'us:WMT': 'FY2028', 'adr:INFY': 'FY2028', 'adr:TAL': 'FY2028' }
            expect(inputs.fiscalYear).toBe(fiscalYears[r.key] ?? 'FY2027')
            // 2026-12-24 起复核的港股用当天汇率（人民币 1.17、美元 7.84）；更早的研究沿用 1.10 假设
            const hkReviewed = [...hkRows, ...bigRows, ...eventRows, ...hk2Rows, ...poolRows, ...finRows, ...condRows, ...leadRows, ...plainRows, ...radarRows, ...blueRows, ...lastRows, ...laterRows].some(s => s.key === r.key)
            // 中芯国际 A 股：账本是美元，价钱是人民币，用当天汇率 6.70
            const usdCny = inputs.currency === 'USD' && r.currency === 'CNY'
            const fx = inputs.currency === r.currency ? 1 : usdCny ? 6.7 : !hkReviewed ? 1.1 : inputs.currency === 'USD' ? 7.84 : 1.17
            if (usdCny) expect(r.key).toBe('cn:688981')
            else if (fx !== 1) expect([inputs.currency, r.currency]).toEqual([hkReviewed && inputs.currency === 'USD' ? 'USD' : 'CNY', 'HKD'])
            expect(inputs.fx).toBe(fx)
            const drivers = inputs.perShare
            const multiples = inputs.multiples as number[]
            expect(drivers).toHaveLength(3)
            expect(multiples).toHaveLength(3)
            method.values.forEach((v, i) => {
              expect(drivers[i]).toBeGreaterThan(0)
              expect(multiples[i]).toBeGreaterThan(0)
              expect(Math.abs(v - drivers[i] * multiples[i] * fx), r.key).toBeLessThanOrEqual(.005001)
            })
            continue
          }
          if (method.name !== 'PE') continue
          if (r.value?.primaryMethod === 'PE' && inputs.epsForward && inputs.forwardYearBound !== true && !Array.isArray(inputs.eps2027)) {
            expect(r.value.kind, `${r.key}: 未绑定预测财年的forward EPS不能认证为今日价值`).toBe('undated')
          }
          const multiples = Array.isArray(inputs.multiples) ? inputs.multiples
            : ['low', 'base', 'high'].map(k => (inputs.researchMultiples as Record<string, number>)[k])
          const earnings = Array.isArray(inputs.eps2027) ? inputs.eps2027 : Array(3).fill(inputs.epsForward)
          expect(multiples).toHaveLength(3)
          method.values.forEach((v, i) => {
            expect(typeof earnings[i]).toBe('number')
            expect(typeof multiples[i]).toBe('number')
            // Different rounding conventions can differ by one cent.
            expect(Math.abs(v - earnings[i] * multiples[i]), r.key).toBeLessThanOrEqual(.010001)
          })
        }
        for (const source of r.sources) {
          if (/^https?:\/\//i.test(source.url)) continue
          expect(source.url.startsWith('.local/')).toBe(false)
          const path = /^(research|data)\//.test(source.url) ? `public/${source.url}` : source.url
          expect(existsSync(path), `${r.key} source ${path}`).toBe(true)
        }
      }
    })
  }
})
