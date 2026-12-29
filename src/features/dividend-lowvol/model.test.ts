import { describe, expect, it } from 'vitest'
import { datasetFreshness } from '../../utils/datasetEnvelope'
import { lookthroughFixture } from './fixture'
import {
  arrange, basis, boardName, cashText, cheapFrom, comparison, conclusion, dataNotices, growthCapped, precise, relation, robustness, scoreText, sectorDrift, stockNotices, traps,
  verdict, versusPast, vpText, yearEnds,
} from './model'
import { lookthroughSchema } from './types'

describe('结论', () => {
  it('五档的分界', () => {
    expect([100, 80, 79.9, 60, 59.9, 40, 39.9, 20, 19.9, 0].map(s => verdict(s).word))
      .toEqual(['便宜', '便宜', '偏便宜', '偏便宜', '差不多', '差不多', '偏贵', '偏贵', '贵', '贵'])
  })
  it('分数不会写成已经过线', () => {
    expect([79.6, 80, 19.7, 70.8].map(scoreText)).toEqual(['79', '80', '19', '71'])
  })
  it('一句话由数据推出', () => {
    expect(conclusion(1.28, 70.4)).toBe('按本站中性估算，现价约是估出价值的 78%，评分 70：偏便宜，还没到 80 分的便宜线')
    expect(conclusion(0.6, 7)).toContain('估出价值的 167%，评分 7：贵')
    expect(conclusion(1.5, 84)).toContain('便宜，达到 80 分的便宜线')
    expect(conclusion(1, 50)).toContain('差不多，不便宜也不贵')
    expect(conclusion(0.8, 31)).toContain('偏贵，低于 20 分才算贵')
  })
  it('保守和乐观跨过 50 分要说结论会变', () => {
    expect(robustness([45, 70, 90])).toContain('换个假设结论就会变')
    expect(robustness([82, 90, 95])).toContain('结论一样')
    expect(robustness([55, 70, 90])).toContain('都没说贵')
    expect(robustness([10, 30, 45])).toContain('都没说便宜')
  })
  it('刚跨过 50 分但分档没变，要写出小数，不说结论会变', () => {
    const line = robustness([49.8, 50, 50.2])
    expect(line).toContain('分档没变：保守算 49.8 分，现价略高于估出的价值；乐观算 50.2 分，现价略低')
    expect(line).not.toContain('结论就会变')
    expect([49.8, 50, 50.2, 49.97].map(scoreText)).toEqual(['49.8', '50', '50.2', '49.97'])
  })
  it('正好等于 1 单独说，不算低也不算高', () => {
    expect([1.001, 1, 0.999].map(relation)).toEqual(['below', 'equal', 'above'])
    expect([1.001, 1, 0.999, 1.18].map(vpText)).toEqual(['1.001', '1.00', '0.999', '1.18'])
  })
  it('边界分数的说法不矛盾', () => {
    expect(conclusion(0.7, 20)).toContain('评分 20：偏贵，低于 20 分才算贵')
    expect(conclusion(1.43, 80)).toContain('评分 80：便宜，达到 80 分')
  })
  it('数据没跟上时写成历史估算，不说现价', () => {
    expect(conclusion(1.28, 70.4, '2025-12-29')).toBe('截至 2025 年 12 月 29 日的历史估算，当时的价格约是估出价值的 78%，评分 70：偏便宜，还没到 80 分的便宜线')
  })
  it('和自己过去比，措辞随数值变', () => {
    expect(versusPast(69.59, '2018-12-28', 64)).toBe('不过和它自己 2018 年底以来比，约 70% 的周比现在便宜，不算难得的低点。')
    expect(versusPast(5, '2018-12-28', 85)).toBe('和它自己 2018 年底以来比，约 5% 的周比现在便宜，是少见的低点。')
    expect(versusPast(95, '2019-03-01', 30)).toBe('和它自己 2019 年 3 月以来比，约 95% 的周比现在便宜，离最贵的时候不远。')
    expect(versusPast(null, '2018-12-28', 64)).toContain('缺历史分位')
  })
})

describe('对照和四个坑', () => {
  it('用官方市盈率和它的分位，矛盾写进标题', () => {
    const { title, rows } = comparison(lookthroughFixture())
    expect(rows.map(r => r.side)).toEqual(['dear', 'mid', 'cheap'])
    expect(rows[0]).toMatchObject({ label: '官方市盈率', value: '8.57 倍', note: '历史上 98% 的周比现在便宜' })
    expect(title).toBe('说法打架：官方市盈率（历史 98% 高位）说偏贵，股息率说一般，股息率减国债说便宜；穿透说偏便宜')
    const two = lookthroughFixture()
    two.current.pct = { pe: 10, peOfficial: 98.3, dy: 70.07, spread: 23.4, vp: 69.6 }
    expect(comparison(two).title).toBe('说法打架：官方市盈率（历史 98% 高位）、股息率说偏贵，股息率减国债说便宜；穿透说偏便宜')
    expect(comparison(two).rows[1]!.note).toContain('70.1%')
    const same = lookthroughFixture()
    same.current.pct = { pe: 90, peOfficial: 11, dy: 11, spread: 11, vp: 10 }
    expect(comparison(same).title).toBe('方向相同：软件上的数说便宜，穿透说偏便宜')
  })
  it('分位按原始数值判档，不先四舍五入', () => {
    const data = lookthroughFixture()
    data.current.pct = { pe: null, peOfficial: 69.6, dy: 30.4, spread: 30, vp: null }
    const { rows } = comparison(data)
    expect(rows.map(r => r.side)).toEqual(['mid', 'mid', 'cheap'])
    expect(rows.map(r => r.note.match(/[\d.]+%/)![0])).toEqual(['69.6%', '30.4%', '30%'])
  })
  it('缺数写明无法判断，不进标题的比较', () => {
    const data = lookthroughFixture()
    data.current.peOfficial = null
    data.current.pct.dy = null
    const { rows, title } = comparison(data)
    expect(rows.map(r => r.side)).toEqual(['unknown', 'unknown', 'cheap'])
    expect([rows[0]!.value, rows[1]!.note]).toEqual(['缺数', '缺历史分位'])
    expect(title).toBe('方向相同：软件上的数说便宜，穿透说偏便宜；官方市盈率、股息率缺数，没法比')
    data.current.spread = null
    expect(comparison(data).title).toBe('软件上的数缺数，没法对照；穿透说偏便宜')
  })
  it('四个坑按数据判断中没中', () => {
    const data = lookthroughFixture()
    expect(traps(data).map(t => t.hit)).toEqual(['yes', 'yes', 'yes', 'no'])
    data.current.peNormalized = 7
    data.current.dy = 0.06
    const t = traps(data)
    expect(t.map(x => x.hit)).toEqual(['no', 'yes', 'no', 'no'])
    expect(t[0]!.text).toContain('同样按指数权重算，现在的利润对应 7.4 倍')
    expect(t[3]!.text).toContain('按本站中性假设倒推，让估值正好等于现价的风险补偿约为 6.3%')
  })
  it('缺数的坑写无法判断，不写没中', () => {
    const data = lookthroughFixture()
    Object.assign(data.current, { peNormalized: null, dy: null, impliedErp: [null, null, null] })
    data.drift.turnover = []
    const t = traps(data)
    expect(t.map(x => x.hit)).toEqual(['unknown', 'unknown', 'unknown', 'unknown'])
    expect(t[3]!.big).toBe('算不出')
    expect(t.map(x => x.text).join('')).not.toMatch(/NaN|没中|约为/)
  })
  it('正好差 0.5 个百分点算中了，不受小数误差影响', () => {
    const data = lookthroughFixture()
    Object.assign(data.current, { rf: 0.0153, g: 0.0103, dy: 0.05 })
    expect(traps(data)[2]).toMatchObject({ hit: 'yes' })
    data.current.dy = 0.05004
    expect(traps(data)[2]!.hit).toBe('some')
    expect(traps(data)[2]!.text).toContain('0.496 个百分点')
    expect(precise(9.96, 0, [3, 10])).toBe('9.96')
  })
  it('行业变化取最大的几个，没有的记 0', () => {
    expect(sectorDrift(lookthroughFixture(), 2)).toEqual([{ board: '银行', weights: [0.2, 0.5] }, { board: '房地产', weights: [0.15, 0] }])
  })
})

describe('成分股', () => {
  const rows = lookthroughFixture().constituents
  it('每类公司的依据不一样', () => {
    expect(basis(rows[0]!)).toBe('照它的赚钱能力，合理市净率 PB 约 0.78，现在 0.60；不良率 1.18%，拨备覆盖率 240%。')
    expect(basis(rows[2]!)).toContain('跨周期的正常利润只有现在的 78%')
    expect(basis(rows[3]!)).toContain('现金只够付 72%')
    expect(basis(rows[4]!)).toContain('现金数据不全，分红没打折')
    expect(basis({ ...rows[2]!, normProfit: 0 })).toContain('价值按零算')
    expect(rows.map(cashText)).toEqual(['不查', '不查', '够', '够 72%', '没数据'])
  })
  it('缺数、零、亏损分开说', () => {
    const coal = rows[2]!
    expect(basis({ ...coal, normProfit: null })).toContain('缺正常利润的数')
    expect(basis({ ...coal, normProfit: null })).not.toContain('按零算')
    expect(basis({ ...coal, ttm: null })).toContain('缺最近一年的利润')
    expect(basis({ ...coal, ttm: 0 })).toContain('没赚到钱')
    expect(basis({ ...coal, ttm: -1 })).toContain('最近一年亏损')
    expect(basis({ ...coal, normProfit: -1, vp: [0.2, 0.2, 0.2] })).toContain('价值比按下限 0.20 记')
    expect(cashText({ ...coal, cashCover: null })).toBe('没数据')
    expect(cashText({ ...coal, board: '保险Ⅱ', cashCover: null })).toBe('不查')
    expect([0.5, 0.504, 0.996, 1].map(cashCover => cashText({ ...coal, cashCover }))).toEqual(['最多够一半', '够 50.4%', '够 99.6%', '够'])
  })
  it('说清便宜来自哪一类，低于 1 的占多少', () => {
    expect(cheapFrom(rows)).toBe('便宜主要来自银行：银行占 50.0%、价值比 1.38。其余的，一般公司占 14.0%、价值比 1.60；公用事业占 16.0%、价值比 0.90；周期股占 20.0%、价值比 0.70。按权重算，36% 的持仓价值比低于 1，也就是现价比价值高。')
    expect(cheapFrom([rows[2]!])).toContain('没有哪一类便宜')
    expect(growthCapped(lookthroughFixture())).toBe(0)
  })
  it('按权重分行业，按价值比全部一起排', () => {
    expect(arrange(rows, 'weight').map(g => [g.board, g.rows.length])).toEqual([['银行', 2], ['煤炭开采', 1], ['电力', 1], ['家电', 1]])
    expect(arrange(rows, 'cheap')[0]!.rows[0]!.name).toBe('格力电器')
    expect(arrange(rows, 'dear')[0]!.rows[0]!.name).toBe('中国神华')
  })
})

it('行业名去掉分级记号', () => {
  expect(['银行Ⅱ', '电力'].map(boardName)).toEqual(['银行', '电力'])
})

it('每年取最后一周，结构不对就报错', () => {
  const ends = yearEnds(lookthroughFixture().weekly)
  expect(ends.map(w => w[0].slice(0, 4))).toEqual(['2023', '2024', '2025', '2026'])
  expect(lookthroughSchema.safeParse({}).success).toBe(false)
})

describe('读取时的校验', () => {
  const broken = (change: (d: ReturnType<typeof lookthroughFixture>) => void): boolean => {
    const data = lookthroughFixture()
    change(data)
    return lookthroughSchema.safeParse(data).success
  }
  it('核心数据不对就不放行', () => {
    expect(broken(() => {})).toBe(true)
    expect(broken(d => { delete (d.current as Partial<typeof d.current>).pct })).toBe(false)
    expect(broken(d => { d.weekly = [] })).toBe(false)
    expect(broken(d => { d.weekly[3]![0] = '2026-13-01' })).toBe(false)
    expect(broken(d => { d.current.score = [1, NaN, 3] })).toBe(false)
    expect(broken(d => { d.constituents[0]!.vp = [1, 2] as never })).toBe(false)
    expect(broken(d => { d.drift.snapshots[0]!.sectors = null as never })).toBe(false)
    expect(broken(d => { d.sensitivity.vp = null as never })).toBe(false)
  })
  it('次要读数缺了记成空，停更和剔除名单缺了当没有', () => {
    const data = lookthroughFixture()
    delete (data.current as Partial<typeof data.current>).peOfficial
    data.current.pct.dy = '70' as never
    delete (data.checks as Partial<typeof data.checks>).stale
    const parsed = lookthroughSchema.safeParse(data)
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error))
    expect(parsed.data.current.peOfficial).toBeNull()
    expect(parsed.data.current.pct.dy).toBeNull()
    expect(parsed.data.checks.stale).toEqual([])
  })
})

it('过期、部分更新、最新周早于文件日期都要提示', () => {
  const ok = datasetFreshness({ asOf: '2026-12-25', expectedLagDays: 5, calendar: 'cn', status: 'complete' }, new Date('2026-12-26T10:00:00Z'))
  expect(dataNotices('2026-12-25', '2026-12-25', ok)).toEqual([])
  expect(dataNotices('2026-12-25', '2026-12-25', { ...ok, partial: true })[0]).toContain('一部分来源没更新')
  expect(dataNotices('2026-12-25', '2026-12-18', ok)[0]).toContain('每周评分只到 2026 年 12 月 18 日')
  const old = datasetFreshness({ asOf: '2025-12-29', expectedLagDays: 5, calendar: 'cn', status: 'complete' }, new Date('2026-12-26T10:00:00Z'))
  expect(dataNotices('2025-12-29', '2025-12-29', old)[0]).toContain('评分只算到 2025 年 12 月 29 日')
  expect(dataNotices('2026-12-25', '2026-12-25', null)).toHaveLength(1)
})

it('列出停更和没算进去的股票', () => {
  const { checks } = lookthroughFixture()
  expect(stockNotices(checks)).toEqual([])
  expect(stockNotices({ ...checks, stale: [{ code: '600016', name: '民生银行', date: '2026-11-20' }], dropped: [{ code: '000001', name: '平安银行', reason: '没有市值' }] }))
    .toEqual(['民生银行（600016）的数据停在 2026 年 11 月 20 日', '平安银行（000001）没算进去：没有市值'])
})
