import { describe, expect, it } from 'vitest'
import { figuresHeading, keyFigures } from './keyFigures'
import { growthText } from './keyMetrics'

const show = (m: [string, string][], market = 'us') => keyFigures(m, market).map(f => `${f.label} ${f.value}${f.change ? ` ${f.change}` : ''}`)

describe('关键数字：宁可少列', () => {
  it('同一句写明唯一币种才补上，认不出就不列', () => {
    const tsm: [string, string][] = [
      ['财报期', '2026 年第三季度，期末 2026-09-30'],
      ['三季度收入', '14,942.4 亿新台币（+50.9%），折 467.2 亿美元（+41.2%）'],
      ['三季度利润率', '毛利率 66.4%、营业利润率 58.7%。上年同期毛利率 59.5%'],
      ['现金流', '经营现金流 9,197.7 亿，资本开支 4,432.1 亿，自由现金流 4,765.6 亿新台币'],
    ]
    expect(keyFigures(tsm, 'adr', 9).map(f => `${f.label} ${f.value}`)).toEqual(['三季度收入 14,942.4 亿新台币', '毛利率 66.4%', '营业利润率 58.7%', '经营现金流 9,197.7 亿新台币', '资本开支 4,432.1 亿新台币', '自由现金流 4,765.6 亿新台币'])
    expect(figuresHeading(keyFigures(tsm, 'adr'))).toEqual({ title: '本季关键数字', period: '2026 年第三季度' })
    expect(show([['现金流', 'Q2 CFO 53.70 亿、FCF 44.77 亿']])).toEqual([])
    expect(show([['Q2 收入', '10 亿美元；经营现金流 5 亿港元；净利 3 亿']])).toEqual(['Q2 收入 10 亿美元', '经营现金流 5 亿港元'])
  })
  it('港股「亿元」要写明哪种元', () => {
    expect(show([['原件财务核读', 'H1收入198.08亿元、归母42.67亿元']], 'hk')).toEqual([])
    expect(show([['原件财务核读', 'H1收入95.2亿人民币、基本EPS0.88元']], 'hk')).toEqual(['H1收入 95.2亿人民币', '基本EPS 0.88元人民币'])
  })
  it('累计、合计、缺口、上限、计划、指引不列，后面省略主语的数字也不列', () => {
    expect(show([
      ['财报期', '2026 年第三季度'],
      ['现金消耗与融资', '三季度经营现金流 −3.414 亿、资本开支 4.972 亿，合计流出约 8.39 亿。前三季合计流出约 14.35 亿，经营现金流 78.69 亿美元'],
      ['现金流和资本开支', '简单相减后缺口约 2.29 亿美元'],
      ['现金、负债及摊薄', '资金上限 5 亿美元'],
      ['下季指引', '收入约 387 亿美元'],
      ['11 月营收', '5,619 亿新台币，1–11 月收入 50,475 亿新台币'],
    ])).toEqual([])
  })
  it('对比期之后的数字也是对比期的', () => {
    expect(show([['三季度利润率', '上年同期毛利率 59.5%、营业利润率 50.6%']])).toEqual([])
  })
  it('前面写明 Q2，后面的利润也是 Q2，不归到半年', () => {
    const f = keyFigures([['财报期', '截至2026-06-30的半年'], ['原件财务核读', 'Q2收入2047.85亿人民币、归属利润560.22亿人民币；H1收入4012.43亿人民币、归属利润1141.15亿人民币']], 'hk')
    expect(f.map(x => x.period)).toEqual(['Q2', 'Q2', '截至2026-06-30的半年', '截至2026-06-30的半年'])
    expect(figuresHeading(f).title).toBe('关键数字')
  })
  it('半年、TTM 不叫本季；同时写了几个期间又没逐项说明的不列', () => {
    const cn = keyFigures([['2026H1收入 / 同比', '62.72 亿元 / 21.46%'], ['2026H1归母 / 扣非', '6.41 亿元 / 5.80 亿元']], 'cn')
    expect(cn[0]).toMatchObject({ value: '62.72 亿元', change: '+21.46%' })
    expect(figuresHeading(cn)).toEqual({ title: '关键数字', period: '2026H1' })
    expect(show([['财报期', '2026Q2及H1'], ['原件财务核读', '收入 US$5bn；净利 US$1bn']])).toEqual([])
    expect(show([['财务', '收入 $5bn；净利 $1bn']])).toEqual([])
  })
  it('增幅、占比、单价变化不当金额；未重取的旧数不列', () => {
    expect(show([['Q2 收入', '$22bn（+48%）；实际价格 −13%；经常性收入占 85%'], ['Q2 财务', 'underlying EPS +2.4%；净利 $1bn']])).toEqual(['Q2 收入 $22bn +48%', '净利 $1bn'])
    expect(show([['原数据（本轮未重取）·TTM 营收 / 净利', '$16.58bn / $1.96bn']])).toEqual([])
  })
  it('「1Q FY2027」是单季不是全年；上游等分部的数字不当全公司', () => {
    expect(keyFigures([['最新季度', '1Q FY2027收入18.74亿美元（+23.1%）、归母净利2.73亿']], 'hk')).toMatchObject([{ period: '1Q FY2027', quarter: true }, { period: '1Q FY2027', value: '2.73亿美元' }])
    expect(show([['财务', 'H1归属净利US$11.248bn；上游Q2营业净利US$3.231bn、经营现金US$5.546bn']], 'adr')).toEqual(['H1归属净利 US$11.248bn'])
  })
  it('同名不同口径只留第一个；「恒汇率 EPS +7.9%」是增幅；行名含「与」不等于多个期间', () => {
    expect(show([['财务', 'Q2 IFRS净利€343m、EPS€0.29；business净利€2.501bn、EPS€2.09；adjusted恒汇率EPS+7.9%']], 'adr')).toEqual(['Q2 IFRS净利 €343m', 'EPS €0.29', 'business净利 €2.501bn'])
    expect(show([['三季度收入与毛利率', '收入 2.678 亿美元（+73%）；GAAP 毛利率 33.6%，非 GAAP 38.4%']], 'ndx')).toEqual(['收入 2.678 亿美元 +73%', 'GAAP 毛利率 33.6%'])
  })
  it('分部收入跟着收入行', () => {
    expect(show([['财报期', '2027 财年第一季度'], ['一季度收入', '922.79 亿美元（+19%）；微软云 639 亿（+30%）']])).toEqual(['一季度收入 922.79 亿美元 +19%', '微软云 639 亿美元 +30%'])
  })
})

it('同比正数补「+」；含义不确定的不动', () => {
  expect(growthText('同比', '21.95%')).toBe('+21.95%')
  expect(growthText('2026H1扣非同比', '13.92%')).toBe('+13.92%')
  for (const [l, v] of [['同比', '-8.7%'], ['同比', '0.0%'], ['毛利率同比', '3.0%'], ['同比下降', '5%'], ['亏损同比', '5%'], ['净利率', '27%'], ['同比', '扭亏']]) expect(growthText(l, v)).toBe(v)
})
