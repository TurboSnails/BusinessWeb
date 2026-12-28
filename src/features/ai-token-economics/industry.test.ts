import { describe, expect, it } from 'vitest'
import {
  INDUSTRY_POINTS, annualizedGrowth, capexSum, industrySeries, latestOf, monthMove, pointsOf, revenuePerMillionTokens, toTrillionPerMonth,
  tokenVolumeSeries, trendOf, yearMultiple, yoyOf, type IndustryPoint,
} from './industry'

const pt = (entity: string, metric: string, date: string, value: number, extra: Partial<IndustryPoint> = {}): IndustryPoint =>
  ({ entity, metric, date, value, unit: '十亿美元', sourceType: '公司财报', outlet: 'x', url: 'https://example.com', ...extra })

const sample = [
  pt('A', '季度收入', '2025-03-31', 10), pt('A', '季度收入', '2025-06-30', 11), pt('A', '季度收入', '2026-03-31', 13),
  pt('A', '季度收入', '2026-06-30', 15, { yoy: 0.4 }), pt('A', '指引', '2026-09-30', 99, { kind: 'guidance' }),
]

describe('industry 查询与换算', () => {
  it('pointsOf 默认不含指引，按日期升序', () => {
    expect(pointsOf('A', '季度收入', sample).map(p => p.date)).toEqual(['2025-03-31', '2025-06-30', '2026-03-31', '2026-06-30'])
    expect(pointsOf('A', '指引', sample)).toHaveLength(0)
    expect(pointsOf('A', '指引', sample, { guidance: true })).toHaveLength(1)
  })

  it('yoyOf 优先用披露值，否则找一年前同指标', () => {
    expect(yoyOf(sample[3], sample)).toBe(0.4)
    expect(yoyOf(sample[2], sample)).toBeCloseTo(0.3)
    expect(yoyOf(sample[0], sample)).toBeUndefined()
  })

  it('monthMove 只和约 30 天前的点比，没有就不算', () => {
    const rent = [pt('G', '租价', '2026-10-24', 9), pt('G', '租价', '2026-11-28', 3), pt('G', '租价', '2026-12-27', 3.3)]
    expect(monthMove('G', '租价', rent)?.from.date).toBe('2026-11-28')
    expect(monthMove('G', '租价', rent)?.change).toBeCloseTo(0.1)
    expect(monthMove('G', '租价', [rent[0], rent[2]])).toBeUndefined()
  })

  it('trendOf 比较最近两期同比', () => {
    expect(trendOf('A', '季度收入', 1.5, sample)).toMatchObject({ dir: '加速' })
  })

  it('annualizedGrowth 按天数折算，间隔太短不算', () => {
    expect(annualizedGrowth({ date: '2025-01-01', value: 1 }, { date: '2026-01-01', value: 3 })).toBeCloseTo(2)
    expect(annualizedGrowth({ date: '2025-01-01', value: 1 }, { date: '2025-02-01', value: 3 })).toBeUndefined()
  })

  it('yearMultiple 取一年前最近一点', () => {
    const r = yearMultiple('A', '季度收入', 75, sample)!
    expect(r.from.date).toBe('2025-06-30')
    expect(r.multiple).toBeCloseTo(15 / 11)
  })

  it('Token 处理量统一折算为万亿 / 月', () => {
    expect(toTrillionPerMonth(32, '十亿 / 分钟')).toBeCloseTo(1382.4)
    expect(toTrillionPerMonth(180, '万亿 / 天')).toBe(5400)
    expect(toTrillionPerMonth(1, '未知')).toBeUndefined()
    const s = tokenVolumeSeries([{ week: '2026-11-23', tokens: 7e12 }])
    expect(s.find(x => x.key === 'openrouter')?.points[0].v).toBeCloseTo(30)
  })

  it('每百万 Token 收入：10 亿美元年化 ÷ 每天 40 万亿 Token ≈ 0.068 美元', () => {
    expect(revenuePerMillionTokens(1, 40)).toBeCloseTo(0.0685, 3)
  })

  it('industrySeries 以百分数画同比', () => {
    const [s] = industrySeries([{ entity: 'A', metric: '季度收入', tone: 1 }], { as: 'yoy', points: sample })
    expect(s.points.map(p => Math.round(p.v!))).toEqual([30, 40])
  })
})

describe('industry.json 数据完整性', () => {
  it('每条都有出处链接、来源类型与合法日期', () => {
    for (const p of INDUSTRY_POINTS) {
      expect(p.url, `${p.entity} ${p.metric} ${p.date}`).toMatch(/^https?:\/\//)
      expect(p.sourceType).toBeTruthy()
      expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Number.isFinite(p.value)).toBe(true)
    }
  })

  it('关键序列覆盖到 2026 年三季度', () => {
    for (const [e, m] of [['AWS', '季度收入'], ['Google Cloud', '季度收入'], ['Azure', '同比增速'], ['CoreWeave', '季度收入'], ['阿里云', '季度收入']]) {
      expect(latestOf(e, m)?.date, `${e} ${m}`).toBe('2026-09-30')
    }
    expect(latestOf('Snowflake', '产品收入')?.date).toBe('2026-10-31')
  })

  it('四大云同季资本开支可加总', () => {
    expect(capexSum('2026-09-30')).toBeGreaterThan(capexSum('2025-09-30')!)
  })
})
