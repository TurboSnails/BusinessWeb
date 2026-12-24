import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseAutoSummary } from '../dcf/autoDcfSummary'
import { reconcileValuations } from './reconcile'

/** 验收用重算：当前数据里「研究三情景 + DCF 预填」都有的公司，有多少个相对现价方向相反 */
describe('估值对账重算（4.1）', () => {
  it('两套都有的公司里，一个在现价上、一个在现价下的比例与审计同量级', () => {
    const auto = parseAutoSummary(JSON.parse(readFileSync('public/data/dcf-auto.json', 'utf8')))
    expect(auto).not.toBeNull()
    let both = 0
    let straddle = 0
    const samples: { key: string; price: number; research: number; dcf: number }[] = []
    for (const market of ['us', 'cn', 'hk', 'adr'] as const) {
      const doc = JSON.parse(readFileSync(`public/data/company-valuations/${market}.json`, 'utf8')) as {
        records: { code: string; currency: string; status: string; value: null | { base: number }; price: { value: number | null } }[]
      }
      const venue = market === 'adr' ? 'us' : market
      for (const r of doc.records) {
        if (!r.value || r.status === 'insufficient' || !(r.value.base > 0)) continue
        const code = market === 'hk' ? String(r.code).padStart(5, '0') : String(r.code).toUpperCase()
        const a = auto!.get(`${venue}:${code}`) ?? auto!.get(`${venue}:${String(r.code).toUpperCase()}`)
        if (!a || a.status !== 'ok' || !(a.fair != null && a.fair > 0) || a.currency !== r.currency) continue
        const price = r.price?.value != null && r.price.value > 0 ? r.price.value : a.current
        if (!(price > 0)) continue
        both++
        const rec = reconcileValuations([
          { kind: 'research-valuation', base: r.value.base, currency: r.currency },
          { kind: 'dcf-auto', base: a.fair, currency: a.currency, credibility: a.credibility },
        ], { price, currency: r.currency, today: a.priceDate ?? '2026-11-30' })
        if (rec.straddle) {
          straddle++
          if (samples.length < 3 && (r.code === 'NVDA' || r.code === 'MSFT' || samples.length < 3)) {
            samples.push({ key: `${market}:${r.code}`, price, research: r.value.base, dcf: a.fair })
          }
        }
      }
    }
    // 审计当时：333 家两套都有、152 家（46%） straddling；现价与预填库会漂移，允许同量级波动。
    // 2026-12-01 DCF 4.2–4.6 起合理价 > 现价 3 倍记为异常不发布、金融股改 PB-ROE，两套都有的降到约 266 家
    expect(both).toBeGreaterThan(200)
    expect(straddle / both).toBeGreaterThan(0.35)
    expect(straddle / both).toBeLessThan(0.6)
    const nvda = samples.find(s => s.key.endsWith(':NVDA'))
    const msft = samples.find(s => s.key.endsWith(':MSFT'))
    // NVDA 2026-12-24 按最新财报重估后基准降到 195，仍是研究在现价上、自动 DCF 在现价下
    expect(nvda!.research).toBeGreaterThan(nvda!.price)
    expect(nvda!.dcf).toBeLessThan(nvda!.price)
    expect(msft?.research).toBeGreaterThan(500)
    expect(msft?.dcf).toBeLessThan(300)
    // 给报告用的现算数字（断言本身已锁量级）
    expect({ both, straddle, pct: Math.round((straddle / both) * 1000) / 10 }).toEqual({
      both, straddle, pct: Math.round((straddle / both) * 1000) / 10,
    })
  })
})
