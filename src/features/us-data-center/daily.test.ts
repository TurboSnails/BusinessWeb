import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  amountSortValue, filterRatings, formatUsdAmount, insiderTitleZh, insiderTradeLabel, isStale, lagDays, parseInsider, parseRatings, parseTrending, secureFormUrl, symbolLink, targetChangePct,
  type RatingsData,
} from './daily'

const publicJson = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../../public/data/${name}`, import.meta.url), 'utf8'))

describe('每日快照文件能被前端解析', () => {
  it('内部交易：三部分都有行，聚集标记与站内公司库链接字段存在', () => {
    const data = parseInsider(publicJson('us-insider-trades.json'))
    expect(data.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    for (const key of ['clusters', 'buys', 'sells'] as const) expect(data.sections[key].rows.length).toBeGreaterThan(0)
    expect(data.sections.buys.rows.every(row => row.type === 'buy')).toBe(true)
    expect(data.sections.sells.rows.every(row => row.type === 'sell')).toBe(true)
    expect(data.sections.buys.rows.some(row => typeof row.cluster === 'boolean')).toBe(true)
    // 快照里 Form 4 全是 http://www.sec.gov；解析后必须升成 https，避免 https 页面混内容
    const forms = [...data.sections.buys.rows, ...data.sections.sells.rows].map(row => row.formUrl).filter(Boolean)
    expect(forms.length).toBeGreaterThan(0)
    expect(forms.every(url => url!.startsWith('https://www.sec.gov/'))).toBe(true)
    expect(data.sections.sells.rows.some(row => (row.typeText ?? '').includes('Sale+OE'))).toBe(true)
  })

  it('评级变动：行按日期新到旧，公司名表覆盖站内代码', () => {
    const data = parseRatings(publicJson('us-analyst-ratings.json'))
    expect(data.asOf).toBe(data.rows[0]?.date)
    const dates = data.rows.map(row => row.date)
    expect([...dates].sort().reverse()).toEqual(dates)
    expect(data.rows.filter(row => data.symbols[row.symbol]).length).toBe(data.rows.length)
  })

  it('热门股：至少一个来源有带价格的行', () => {
    const data = parseTrending(publicJson('us-trending.json'))
    const rows = Object.values(data.sources).flatMap(source => source?.rows ?? [])
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every(row => Number.isFinite(row.price))).toBe(true)
  })

  it('结构不对时抛「数据格式异常」', () => {
    expect(() => parseInsider({})).toThrow('数据格式异常')
    expect(() => parseRatings({ rows: 'x' })).toThrow('数据格式异常')
    expect(() => parseTrending(null)).toThrow('数据格式异常')
  })
})

describe('过期判断', () => {
  const now = new Date('2026-11-30T15:00:00Z') // 纽约周一 10:00
  it('按纽约日期算自然日，超过 4 天视为停更', () => {
    expect(lagDays('2026-11-27', now)).toBe(3)
    expect(isStale('2026-11-27', now)).toBe(false)
    expect(isStale('2026-11-25', now)).toBe(true)
    expect(isStale(null, now)).toBe(true)
    expect(lagDays('bad', now)).toBeNull()
  })
  it('纽约午夜前后：UTC 已到次日但纽约仍是当天', () => {
    const late = new Date('2026-11-28T03:00:00Z')
    expect(lagDays('2026-11-27', late)).toBe(0)
    expect(lagDays('2026-11-27', late, 'UTC')).toBe(1)
    expect(isStale('2026-11-23', late, 4, 'UTC')).toBe(true)
    expect(isStale('2026-11-23', late)).toBe(false)
  })
})

describe('链接、金额与职务', () => {
  it('在公司库 → 研究页，否则 → 个股查询', () => {
    expect(symbolLink('BRK.B', 'us')).toEqual({ to: '/research-notes/us/BRK.B', inLibrary: true })
    expect(symbolLink('TMS', null)).toEqual({ to: '/research-notes?tab=lookup&s=TMS', inLibrary: false })
  })
  it('金额去掉正负号并用万 / 亿；排序键也用绝对值', () => {
    expect(formatUsdAmount(-9_865_788)).toBe('$987 万')
    expect(formatUsdAmount(345_638)).toBe('$34.6 万')
    expect(formatUsdAmount(250_000_000)).toBe('$2.50 亿')
    expect(formatUsdAmount(5_000)).toBe('$5,000')
    expect(formatUsdAmount(null)).toBe('—')
    expect(amountSortValue(-319_239_416)).toBe(319_239_416)
    expect(amountSortValue(174_369)).toBe(174_369)
    expect(amountSortValue(null)).toBeNull()
  })
  it('SEC Form 4 链接升成 https；非法协议丢掉', () => {
    expect(secureFormUrl('http://www.sec.gov/Archives/edgar/data/1/2/form4.xml')).toBe('https://www.sec.gov/Archives/edgar/data/1/2/form4.xml')
    expect(secureFormUrl('https://www.sec.gov/x.xml')).toBe('https://www.sec.gov/x.xml')
    expect(secureFormUrl('javascript:alert(1)')).toBeNull()
    expect(secureFormUrl(null)).toBeNull()
  })
  it('Sale+OE 标成含行权卖出，普通 Sale 仍是卖出', () => {
    expect(insiderTradeLabel({ type: 'buy', typeText: 'P - Purchase' })).toBe('买入')
    expect(insiderTradeLabel({ type: 'sell', typeText: 'S - Sale' })).toBe('卖出')
    expect(insiderTradeLabel({ type: 'sell', typeText: 'S - Sale+OE' })).toBe('卖出（含行权）')
    expect(insiderTradeLabel({ type: 'other', typeText: 'A - Award' })).toBe('A - Award')
  })
  it('职务缩写翻成中文，不认识的保留', () => {
    expect(insiderTitleZh('Dir, 10%')).toBe('董事、持股 10% 以上')
    expect(insiderTitleZh('Chief Risk Officer')).toBe('Chief Risk Officer')
    expect(insiderTitleZh('')).toBe('—')
  })
})

describe('评级筛选', () => {
  const data: Pick<RatingsData, 'rows' | 'symbols'> = {
    symbols: { AAA: { m: 'us', n: '甲公司' } },
    rows: [
      { date: '2026-11-27', symbol: 'AAA', firm: 'Alpha', action: 'up', fromGrade: 'Hold', toGrade: 'Buy', priorTarget: null, target: 10 },
      { date: '2026-11-27', symbol: 'BBB', firm: 'Beta', action: 'main', fromGrade: 'Buy', toGrade: 'Buy', priorTarget: 10, target: 12 },
      { date: '2026-11-26', symbol: 'CCC', firm: 'Gamma', action: 'init', fromGrade: null, toGrade: 'Buy', priorTarget: null, target: 50 },
      { date: '2026-11-26', symbol: 'DDD', firm: 'Delta', action: 'down', fromGrade: 'Buy', toGrade: 'Sell', priorTarget: 20, target: 15 },
    ],
  }
  it('按类型与关键词筛选', () => {
    expect(filterRatings(data, 'rating').map(row => row.symbol)).toEqual(['AAA', 'DDD'])
    expect(filterRatings(data, 'init').map(row => row.symbol)).toEqual(['CCC'])
    expect(filterRatings(data, 'target').map(row => row.symbol)).toEqual(['BBB', 'DDD'])
    expect(filterRatings(data, 'all', '甲').map(row => row.symbol)).toEqual(['AAA'])
    expect(filterRatings(data, 'all', 'gam').map(row => row.symbol)).toEqual(['CCC'])
  })
  it('目标价变化百分比', () => {
    expect(targetChangePct({ priorTarget: 10, target: 12 })).toBeCloseTo(20)
    expect(targetChangePct({ priorTarget: null, target: 12 })).toBeNull()
  })
})
