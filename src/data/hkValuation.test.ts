import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import previous from '../../public/research/hk-2026-10-07/previous.json'
import { hkValuationDetails } from './details/hkValuation'
import { parseDetails } from './detailParser'
import { scenarioPriceText } from './scenarioPrice'
import { SECTOR_PICKS } from './futureTrendsSectorPicks'

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const valuation = read('public/research/hk-valuation-2026-10-20/audit.json')
const input = read('public/research/hk-2026-10-07/input.json')
const models = read('public/research/hk-2026-10-07/models.json')
const reviewed = read('public/research/hk-2026-10-07/audit.json').companies
const quotes = read('public/research/data-refresh-2026-10-20/yahoo-quote-batch.json').quotes
const snapshot = read('src/data/companyMarketSnapshot.json')

const priceOf = (text?: string) => {
  if (!text || text.includes('[MISSING]')) return null
  const match = text.match(/HK\$([\d,.]+)/)
  return match ? Number(match[1].replace(/,/g, '')) : null
}

describe('HK 2026-10-20 valuation overlay', () => {
  it('同一报价的前瞻 PE 已与港元每股盈利相符，不能再乘财报汇率', () => {
    const seen = new Set<string>()
    for (const row of valuation.companies) {
      if (!row.calculation.multiples) continue
      const q = input.quotes[row.code.slice(1) + '.HK']
      expect(q.currency, row.code).toBe('HKD')
      expect(q.forwardEps * q.forwardPE / q.regularMarketPrice, row.code).toBeCloseTo(1, 5)
      expect(row.calculation.fx, row.code).toBe(1)
      expect(row.calculation.forwardEps, row.code).toBe(q.forwardEps)
      expect(row.scenarios[1].price, row.code).toBe(Number((q.forwardEps * row.sectorBand[1] + 1e-10).toFixed(2)))
      if (q.financialCurrency !== q.currency) {
        seen.add(row.code)
        expect(row.scenarios[1].assumption, row.code).toContain('HKD')
        expect(row.scenarios[1].assumption, row.code).not.toContain('换算至 HKD 汇率')
      }
    }
    expect(seen.size).toBe(77)
    for (const code of ['00992', '00316', '00700']) expect(seen.has(code), code).toBe(true)
  })

  it('covers all 127 prior-review companies and ratings follow the stated rules', () => {
    const actual = parseDetails(hkValuationDetails)
    const expected = (previous as { companies: Array<{ code: string }> }).companies
      .map(({ code }) => `hk:${code}`)
    expect(Object.keys(actual).sort()).toEqual(expected.sort())
    expect(expected).toHaveLength(127)

    for (const key of expected) {
      const item = actual[key]
      expect(item?.rating, key).toBeTruthy()
      expect(item?.scenarios, key).toHaveLength(3)
      expect(item?.headline, key).toContain('估值初稿（未认证）')
      expect(item?.headline, key).toContain('不构成买卖建议') // 覆盖层的结论是用户直接看到的内容，须自带免责声明
      // 口径行须讲清时点、非保底与评级对价格的敏感性（页面「口径与陷阱」展示，2026-10-20 差距分析建议 1）
      const notes = (item?.pitfalls ?? []).join('\n')
      expect(notes, key).toContain('不是今日 DCF 价值，也不是 12 个月目标价')
      expect(notes, key).toContain('悲观价不是最低价，不代表最大损失')
      expect(notes, key).toContain('评级每个工作日随价格按规则重算')
      const scenarios = item!.scenarios!
      expect(scenarios.map(({ name }) => name), key).toEqual(['悲观', '基准', '乐观'])
      expect(scenarios.every(({ prob }) => prob?.includes('[MISSING]')), key).toBe(true)
      const cap = item?.discipline?.invalid ?? ''
      const current = priceOf(item?.ratioNote)
      const bear = priceOf(scenarioPriceText(scenarios[0].price))
      const base = priceOf(scenarioPriceText(scenarios[1].price))
      const numeric = current !== null && bear !== null && base !== null && current > bear
      const ratio = numeric ? (base! - current!) / (current! - bear!) : null
      const displayedRatio = item?.ratioNote?.match(/=(-?[\d.]+):1/)
      if (ratio !== null) expect(Number(displayedRatio?.[1]), key).toBe(Number(ratio.toFixed(2)))
      else expect(item?.ratioNote, key).toContain('[MISSING]')

      let expectedRating: string
      if (cap.includes('TTM EPS为负') && !cap.includes('与10-07复核评级冲突')) expectedRating = '回避'
      else if (cap.includes('复核回避')) expectedRating = '回避'
      else if (!numeric || ratio === null || bear! >= current! || ratio > 8
        || cap.includes('经营现金流为负') || cap.includes('周期行业')) expectedRating = '观察'
      else if (ratio >= 2) expectedRating = '条件关注' // one valuation method caps priority
      else if (ratio >= 1) expectedRating = '条件关注'
      else expectedRating = '观察'
      // 专题笔记给出的评级可以覆盖价格规则，但必须写明规则结果（目前是中芯 H、百济 H）
      const noted = cap.match(/^专题笔记评级（[\d-]+）：(\S+?)，.*价格规则结果为(\S+?)（/)
      if (noted) {
        expect(noted[2], key).toBe(expectedRating)
        expectedRating = noted[1]
      }
      expect(item?.rating, `${key}: ${item?.ratioNote}; ${cap}`).toBe(expectedRating)
    }
  })

  it('explicitly assigns every frozen sector to a PE band without a fallback', () => {
    const script = readFileSync('scripts/review-hk-valuation-2026-10-20.py', 'utf8')
    const mapping = script.split('SECTOR_BANDS = {')[1].split('\n}')[0]
    const entries = [...mapping.matchAll(/'([^']+)': \((\d+),(\d+),(\d+)\)/g)]
    const explicit = Object.fromEntries(entries.map(m => [m[1], m.slice(2).map(Number)]))
    const sectors = [...new Set(previous.companies.map(c => c.sector))].sort()
    expect(Object.keys(explicit).sort()).toEqual(sectors)
    expect(valuation.sectorBands).toEqual(explicit)
    const buckets: Array<[string[], number[]]> = [
      [['综合企业', '公用事业', '电讯'], [8, 10, 12]],
      [['专业零售', '消费者主要零售商', '食物饮品', '家庭电器及用品', '旅游及消闲设施', '纺织及服饰'], [10, 13, 16]],
      [['资讯科技器材', '软件服务', '半导体', '药品及生物科技', '医疗保健'], [12, 16, 20]],
      [['地产', '银行', '汽车', '保险', '建筑', '其他金融', '媒体及娱乐', '工用运输', '石油及天然气', '煤炭', '一般金属及矿石', '工业工程', '工用支援', '黄金及贵金属', '房地产投资信托'], [8, 11, 14]],
    ]
    for (const [names, band] of buckets) for (const sector of names) expect(explicit[sector], sector).toEqual(band)
    expect(script).toContain("assert {c['sector'] for c in companies} <= SECTOR_BANDS.keys()")
    expect(valuation.cyclicalSectors).toEqual(['一般金属及矿石', '汽车', '煤炭', '石油及天然气', '黄金及贵金属'])
    for (const row of valuation.companies) {
      expect(row.sectorBand, row.code).toEqual(explicit[row.sector])
      if (row.calculation.multiples) {
        expect(row.calculation.multiples, row.code).toEqual(explicit[row.sector])
        const eps = row.forwardEps * row.calculation.fx
        const prices = explicit[row.sector].map((pe, i) => Number((eps * [0.8, 1, 1.15][i] * pe + 1e-10).toFixed(2)))
        expect(row.scenarios.map((s: { price: number }) => s.price), row.code).toEqual(prices)
      }
    }
  })

  it('recomputes the 13 financial dividend cases, preserves existing models and derives ratings from inputs', () => {
    const actual = parseDetails(hkValuationDetails)
    const dividendCodes = ['00005', '00388', '01299', '01336', '02318', '02378', '02388', '02601', '02628', '03908', '06030', '06060', '06881']
    expect(valuation.companies.filter((r: { calculation: { method?: string } }) => r.calculation.method === 'div').map((r: { code: string }) => r.code)).toEqual(dividendCodes)
    let dividendPriced = 0
    for (const row of valuation.companies) {
      const code = row.code
      const item = actual[`hk:${code}`]
      const p = snapshot[`hk:${code}`].price
      expect(row.price, code).toBe(p)
      const q = input.quotes[code.slice(1) + '.HK']
        ?? Object.values(input.quotes).find((q: any) => q.symbol === code.slice(1) + '.HK') as any
      expect(q, code).toBeTruthy()
      const review = reviewed.find((r: { code: string }) => r.code === code)
      const finance = ['银行', '保险', '其他金融'].includes(row.sector)
      if (dividendCodes.includes(code)) {
        const dq = quotes[code.slice(1) + '.HK']
        const dps = dq.dividendRate
        const dy = dq.dividendYield
        const missing = !dps || !dy || dq.currency !== 'HKD' || dy < 3 || dy > 8
          || Math.abs(dps / dq.regularMarketPrice * 100 / dy - 1) > 0.05
        expect(row.calculation.currency, code).toBe(dq.currency)
        expect(row.calculation.financialCurrency, code).toBe(dq.financialCurrency)
        expect(row.calculation.dividendRate, code).toBe(dps ?? null)
        if (missing) {
          expect(row.scenarios, code).toHaveLength(0)
          expect(row.missing, code).toMatch(/股息率|币种/)
          for (const scenario of item.scenarios!) expect(scenarioPriceText(scenario.price), code).toContain('[MISSING]')
        } else {
          dividendPriced++
          expect(row.calculation.fx, code).toBe(1) // dividendRate is HKD even when financialCurrency is USD/CNY
          const prices = [0.8, 1, 1.05].map((factor, i) => Number((dps * factor / ([7, 5, 4][i] / 100) + 1e-10).toFixed(2)))
          expect(row.scenarios.map((s: { price: number }) => s.price), code).toEqual(prices)
          expect(item.scenarios!.map(s => priceOf(scenarioPriceText(s.price))), code).toEqual(prices)
          for (const scenario of item.scenarios!) expect(scenario.assumption, code).toContain('特别股息未经公司公告核验')
        }
        expect(row.method, code).toContain('单一方法')
      }
      if (models[code]?.numericDraft) {
        expect(row.calculation.model, code).toEqual(models[code])
        expect(row.scenarios.map((s: { price: number }) => s.price), code)
          .toEqual(['bear', 'base', 'bull'].map(k => Number(models[code][k].toFixed(2))))
      }
      const prices = item.scenarios!.map(s => priceOf(scenarioPriceText(s.price)))
      const [bear, base] = prices
      const ratio = bear !== null && base !== null && p > bear ? (base - p) / (p - bear) : null
      const loss = q?.trailingEps < 0
      const disputed = loss && review.rating === '观察'
      const cyclical = ['资源','煤炭','石油','油气','航运','钢铁','化工','地产开发','有色','铝业','金属','矿业','造纸','水泥','建材','航空','汽车','周期'].some(k => row.sector.includes(k))
      let rating = '观察'
      if (review.rating === '等待证据' || (loss && !disputed)) rating = '回避'
      else if (ratio !== null && ratio >= 1 && ratio <= 8 && !disputed && !cyclical && (finance || !(q?.operatingCashflow < 0))) rating = '条件关注'
      const noted = String(row.capReason).match(/^专题笔记评级（[\d-]+）：(\S+?)，.*价格规则结果为(\S+?)（/)
      if (noted) {
        expect(noted[2], code).toBe(rating)
        rating = noted[1]
      }
      expect(item.rating, code).toBe(rating)
      expect(row.rating, code).toBe(rating)
      if (finance) expect(row.capReason, code).not.toContain('operatingCashflow为负')
    }
    expect(dividendPriced).toBe(9)
    expect(valuation.companies.filter((r: { rating: string }) => r.rating === '回避').map((r: { code: string }) => r.code))
      .toEqual(['01958', '02015', '02238', '09866', '09868'])
  })

  it('2026-12-06 修正：中芯 H、华虹 H 不再用错币种 EPS，百济 H 按每股口径，石药扣除一次性首付款', () => {
    const actual = parseDetails(hkValuationDetails)
    const prices = (key: string) => actual[key]!.scenarios!.map(s => priceOf(scenarioPriceText(s.price))!)
    const current = (key: string) => priceOf(actual[key]!.ratioNote)!
    const rows = Object.fromEntries(valuation.companies.map((r: { code: string }) => [r.code, r]))

    // 中芯 H：PB 法，悲观价低于现价，评级按专题笔记为条件关注，门槛 HK$41.3
    expect(prices('hk:00981')).toEqual([30.3, 63.2, 101.1])
    expect(prices('hk:00981')[0]).toBeLessThan(current('hk:00981'))
    expect(actual['hk:00981']!.rating).toBe('条件关注')
    expect(actual['hk:00981']!.discipline?.zone).toContain('HK$41.3')
    // (Base + 2 × Bear) ÷ 3 = 研究门槛
    expect(Number(((63.2 + 2 * 30.3) / 3).toFixed(1))).toBe(41.3)

    // 华虹 H：PB 法，现价高于基准，观察
    expect(prices('hk:01347')).toEqual([30, 60, 105])
    expect(prices('hk:01347')[0]).toBeLessThan(current('hk:01347'))
    expect(actual['hk:01347']!.rating).toBe('观察')
    for (const code of ['00981', '01347']) {
      const text = actual[`hk:${code}`]!.scenarios!.map(s => s.assumption).join('\n')
      expect(text, code).toContain('人民币')
      expect(text, code).not.toMatch(/×情景系数.*USD/)
    }

    // 百济 H：用专题笔记每 ADS 情景价 $209 / $384 / $570 按 1 ADS = 13 股 H 股折港元，不再把每 ADS EPS 直接套在 H 股上（旧版高估约 13 倍）
    const [bear, base, bull] = prices('hk:06160')
    expect(bear).toBeCloseTo((209 / 13) * 7.78, 0)
    expect(base).toBeCloseTo((384 / 13) * 7.78, 0)
    expect(bull).toBeCloseTo((570 / 13) * 7.78, 0)
    expect(base).toBeLessThan(current('hk:06160'))
    expect(actual['hk:06160']!.scenarios!.map(s => s.assumption).join('\n')).toContain('13')
    expect(rows['06160'].rating).toBe('高质量不追价')

    // 汇率说明与实际所用币种对一致：美元财报公司不再写 CNYHKD
    for (const row of valuation.companies) {
      if (row.calculation.multiples && row.financialCurrency === 'USD') {
        for (const s of row.scenarios) expect(s.assumption, row.code).not.toContain('CNYHKD')
      }
    }

    // 石药：两处评级统一为观察，情景价不含阿斯利康一次性首付款
    expect(actual['hk:01093']!.rating).toBe('观察')
    expect(prices('hk:01093')).toEqual([5.7, 9.2, 12.8])
    expect(actual['hk:01093']!.discipline?.zone).toContain('HK$6.9')
    const cspc = SECTOR_PICKS.biotech.picks.find(p => p.code === '1093.HK')
    expect(cspc?.tier).toBe(actual['hk:01093']!.rating)
    // 中芯 H 在赛道排序里的评级与覆盖层一致（评级只指 H 股）
    const smic = SECTOR_PICKS.semi.picks.find(p => p.code === '688981 / 0981.HK')
    expect(smic?.tier).toBe(actual['hk:00981']!.rating)
    expect(SECTOR_PICKS.semi.rules.join('')).not.toContain('约为 A 股的一半')
  })
})
