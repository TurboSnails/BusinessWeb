import { describe, expect, it } from 'vitest'
import type { EtfTechRecord, TechPeriod } from '../../data/etfTechnical'
import {
  BOND_FUNDS, DEFAULT_FILTERS, OTHER_ETFS, ariaSort, broadMetricsOf, buildRows, daysBetween, filterRows,
  industryLinks, joinTech, nextSort, parseRemark, sessionOf, shortDate, sortRows, splitSubTheme, summarize,
  trendOf, type EtfView,
} from './model'
import { BROAD_ETFS } from '../../data/broadEtf'
import { INDUSTRY_GROUPS } from '../../data/industryEtf'

type Ma = TechPeriod['ma']
const period = (ma: Ma, complete = true): TechPeriod => ({
  asOf: '2026-11-30', complete, count: ma == null ? 10 : 200, ma, macd: '偏多',
  dif: 0, dea: 0, histogram: 0, rsi: 50, rsiState: '中性',
})
const rec = (code: string, day: Ma, week: Ma, extra: Partial<EtfTechRecord> = {}): EtfTechRecord => ({
  code, name: `基金${code}`, kind: '行业', asOf: '2026-11-30', priceSeries: 'qfqday',
  close: 1, previousClose: 1, changePct: 0, return20SessionsPct: 0,
  day: period(day), week: period(week), month: period('震荡'), ...extra,
})

describe('trendOf：周线定方向，日线做确认', () => {
  it('周线多头且日线不是空头 → 上升趋势', () => {
    expect(trendOf(rec('1', '多头', '多头')).status).toBe('up')
    expect(trendOf(rec('1', '震荡', '多头'))).toMatchObject({ status: 'up', label: '上升趋势', hint: null })
  })
  it('周线空头且日线不是多头 → 下降趋势', () => {
    expect(trendOf(rec('1', '空头', '空头')).status).toBe('down')
    expect(trendOf(rec('1', '震荡', '空头'))).toMatchObject({ status: 'down', label: '下降趋势' })
  })
  it('日线与周线方向相反或周线震荡 → 震荡，并给出短期提示', () => {
    expect(trendOf(rec('1', '空头', '多头'))).toMatchObject({ status: 'sideways', label: '震荡', hint: '短期回调' })
    expect(trendOf(rec('1', '多头', '空头'))).toMatchObject({ status: 'sideways', hint: '短期反弹' })
    expect(trendOf(rec('1', '多头', '震荡'))).toMatchObject({ status: 'sideways', hint: '短期转强' })
    expect(trendOf(rec('1', '空头', '震荡'))).toMatchObject({ status: 'sideways', hint: '短期转弱' })
    expect(trendOf(rec('1', '震荡', '震荡'))).toMatchObject({ status: 'sideways', hint: null })
  })
  it('说明用大白话，并标出周期未结束', () => {
    const r = rec('1', '多头', '多头')
    r.week = period('多头', false)
    const reason = trendOf(r).reason
    expect(reason).toContain('周线（本期未结束）：均线向上排开')
    expect(reason).toContain('日线：均线向上排开')
  })
  it('没数据、K 线不足、货币 ETF → 不判断', () => {
    expect(trendOf(undefined).status).toBe('na')
    expect(trendOf(rec('1', null, '多头')).status).toBe('na')
    expect(trendOf(rec('1', '多头', '多头', { kind: '货币' }))).toMatchObject({ status: 'na', label: '现金类' })
  })
  it('债基照常判断，但提示参考价值有限', () => {
    expect(trendOf(rec('1', '震荡', '空头', { kind: '债基' })).reason).toContain('债基净值波动很小')
  })
})

describe('buildRows / joinTech', () => {
  const rows = buildRows()
  it('四类共 79 行：宽基 10、策略商品货币 3、债基 7、行业 59', () => {
    expect(rows).toHaveLength(79)
    expect(rows.filter(r => r.category === 'broad')).toHaveLength(10)
    expect(rows.filter(r => r.category === 'other')).toHaveLength(OTHER_ETFS.length)
    expect(rows.filter(r => r.category === 'bond')).toHaveLength(BOND_FUNDS.length)
    expect(rows.filter(r => r.category === 'industry')).toHaveLength(59)
  })
  it('名称缺失时用行情数据里的名称；策略类补上网格链接；债基没有网格', () => {
    const views = joinTech(rows, new Map([['512890', rec('512890', '震荡', '震荡', { name: '红利低波ETF' })]]))
    const v = views.find(x => x.code === '512890')!
    expect(v.displayName).toBe('红利低波ETF')
    expect(v.gridHref).toBe(`/grid-trading?code=512890&name=${encodeURIComponent('红利低波ETF')}`)
    expect(views.find(x => x.code === '518880')!.displayName).toBe('518880')
    expect(views.find(x => x.code === BOND_FUNDS[0])!.gridHref).toBeNull()
  })
  it('行业持仓分布拆成一项一项', () => {
    expect(splitSubTheme('芯片设计 30.81%、半导体设备 18.92%')).toEqual(['芯片设计 30.81%', '半导体设备 18.92%'])
    expect(splitSubTheme('白酒、食品')).toEqual(['白酒', '食品'])
  })
  it('宽基行带规模/成交快照，入选日与规模日、成交日分开', () => {
    const broad = rows.filter(r => r.category === 'broad')
    expect(broad).toHaveLength(10)
    for (const row of broad) {
      const m = row.broadMetrics!
      expect(m).toBeDefined()
      expect(m.selectedAsOf).toBe('2026-10-13')
      expect(m.aumAsOf).toBe('2026-09-30')
      expect(m.quoteAsOf).toBe('2026-12-17')
      expect(m.aumYi).toBeGreaterThan(0)
      expect(m.turnoverYi).toBeGreaterThan(0)
      expect(m.peers.some(p => p.code === row.code && p.selected)).toBe(true)
      expect(m.peers.every(p => p.aumAsOf === m.aumAsOf && p.quoteAsOf === m.quoteAsOf)).toBe(true)
    }
    const hs300 = broadMetricsOf(BROAD_ETFS.find(x => x.code === '510300')!)
    expect(hs300.aumYi).toBe(1068.79)
    expect(hs300.turnoverYi).toBe(66.9098)
    expect(hs300.peers).toHaveLength(4)
  })
})

describe('industryLinks：本产品笔记优先，去重后附行业笔记，外链保留', () => {
  const itemOf = (code: string) => {
    for (const g of INDUSTRY_GROUPS) {
      const hit = g.items.find(i => i.code === code)
      if (hit) return hit
    }
    throw new Error(`missing ${code}`)
  }

  it('562500 / 159865：产品分析与行业研报并存，产品优先', () => {
    const robot = industryLinks(itemOf('562500'))
    expect(robot.map(l => l.to)).toEqual([
      '/notes/562500-robot-etf-analysis',
      '/notes/robotics-industry-research',
    ])
    expect(robot[1].label).toContain('机器人')

    const livestock = industryLinks(itemOf('159865'))
    expect(livestock.map(l => l.to)).toEqual([
      '/notes/159865-livestock-etf-analysis',
      '/notes/swine-poultry-research',
    ])
    expect(livestock[1].label).toContain('猪肉')
  })

  it('参考笔记就是本产品分析时只留一条，短标题来自清单', () => {
    const chip = industryLinks(itemOf('588200'))
    expect(chip).toEqual([{ label: '科创芯片ETF', to: '/notes/588200-star-chip-etf-analysis', title: '科创芯片ETF' }])
  })

  it('外链不被吞：无本产品笔记时仍保留 http 参考', () => {
    const links = industryLinks({
      code: '999999', name: '测试', market: 'sz', subTheme: 'x', remark: '', weightBasis: '基金资产配置', weightAsOf: '2026-06-30',
      referenceUrl: 'https://example.com/report', referenceTitle: '外部研报',
    })
    expect(links).toEqual([{ label: '外部研报 ↗', href: 'https://example.com/report', title: '外部研报' }])
  })
})

// 用真实分组拼一组假行情：便于检验概览、筛选和排序
const ROWS = buildRows()
const sample = (): EtfView[] => {
  const tech = new Map<string, EtfTechRecord>()
  const broad = ROWS.filter(r => r.category === 'broad').map(r => r.code)
  const tmt = ROWS.filter(r => r.sectionName === 'TMT科技').map(r => r.code)
  // 宽基：前 2 只上升、1 只下降、其余震荡；近 20 日 +1..+10
  broad.forEach((code, i) => tech.set(code, rec(code, i < 2 ? '多头' : '震荡', i < 2 ? '多头' : i === 2 ? '空头' : '震荡', {
    kind: '宽基', changePct: i % 2 === 0 ? 1 : -1, return20SessionsPct: i + 1,
  })))
  // TMT：全部下降趋势，近 20 日 −5
  tmt.forEach(code => tech.set(code, rec(code, '空头', '空头', { changePct: 0.001, return20SessionsPct: -5, asOf: '2026-12-01' })))
  // 货币与债基：不计入概览
  tech.set('511880', rec('511880', '多头', '多头', { kind: '货币', changePct: 0.01 }))
  tech.set(BOND_FUNDS[0], rec(BOND_FUNDS[0], '多头', '多头', { kind: '债基' }))
  return joinTech(ROWS, tech)
}

describe('summarize：页顶概览', () => {
  it('只统计场内 ETF，按走势计数，并给出数据日与板块强弱', () => {
    const s = summarize(sample())
    expect(s.counted).toBe(10 + 16)
    expect(s).toMatchObject({ up: 2, down: 1 + 16, sideways: 7, na: 0 })
    expect(s.todayUp).toBe(5)
    expect(s.todayDown).toBe(5)
    expect(s.todayFlat).toBe(16)
    // 16 只为 12-01、10 只为 11-30：多数日为 12-01，另列 11-30
    expect(s.asOf).toBe('2026-12-01')
    expect(s.otherDates).toEqual([{ date: '2026-11-30', count: 10 }])
    expect(s.groups.map(g => g.name)).toEqual(['宽基', 'TMT科技'])
    expect(s.groups[0].avg20).toBeCloseTo(5.5)
    expect(s.leaders[0].ret20).toBe(10)
    expect(s.laggards[0].ret20).toBe(-5)
  })
  it('没有行情时全为 0，不报错', () => {
    const s = summarize(joinTech(ROWS, new Map()))
    expect(s).toMatchObject({ counted: 0, up: 0, asOf: null, groups: [], leaders: [] })
  })
  it('取数时间早于北京时间 15:00 且同一天 → 标为盘中', () => {
    expect(sessionOf('2026-12-01', '2026-12-01T04:02:56.416Z')).toEqual({ kind: 'intraday', time: '12:02' })
    expect(sessionOf('2026-12-01', '2026-12-01T07:55:00Z')).toEqual({ kind: 'close', time: '15:55' })
    expect(sessionOf('2026-11-30', '2026-12-01T04:02:56Z').kind).toBe('close')
    expect(sessionOf('2026-11-30', undefined)).toEqual({ kind: 'close', time: null })
  })
})

describe('filterRows：搜索、分类、走势', () => {
  const views = sample()
  it('按代码、名称、持仓关键词搜索，多个词同时满足', () => {
    expect(filterRows(views, { ...DEFAULT_FILTERS, q: '510300' }).map(v => v.code)).toEqual(['510300'])
    expect(filterRows(views, { ...DEFAULT_FILTERS, q: '沪深300' }).some(v => v.code === '510300')).toBe(true)
    expect(filterRows(views, { ...DEFAULT_FILTERS, q: '芯片' }).every(v => v.category === 'industry')).toBe(true)
    expect(filterRows(views, { ...DEFAULT_FILTERS, q: '  ' })).toHaveLength(79)
    expect(filterRows(views, { ...DEFAULT_FILTERS, q: '不存在的词' })).toHaveLength(0)
  })
  it('按大类或某个行业组筛选', () => {
    expect(filterRows(views, { ...DEFAULT_FILTERS, section: 'broad-etf' })).toHaveLength(10)
    expect(filterRows(views, { ...DEFAULT_FILTERS, section: 'industry' })).toHaveLength(59)
    expect(filterRows(views, { ...DEFAULT_FILTERS, section: 'ETF-01_TMT科技' })).toHaveLength(16)
  })
  it('按走势筛选，可与分类叠加', () => {
    expect(filterRows(views, { ...DEFAULT_FILTERS, trend: 'up' }).map(v => v.code)).toHaveLength(2 + 1) // 宽基 2 只 + 债基 1 只
    expect(filterRows(views, { ...DEFAULT_FILTERS, section: 'broad-etf', trend: 'down' })).toHaveLength(1)
  })
})

describe('排序', () => {
  it('nextSort：涨跌先从高到低，名称先升序；第三次回到默认', () => {
    const a = nextSort(null, 'ret20')
    expect(a).toEqual({ key: 'ret20', dir: 'desc' })
    const b = nextSort(a, 'ret20')
    expect(b).toEqual({ key: 'ret20', dir: 'asc' })
    expect(nextSort(b, 'ret20')).toBeNull()
    expect(nextSort(b, 'name')).toEqual({ key: 'name', dir: 'asc' })
    expect(ariaSort(a, 'ret20')).toBe('descending')
    expect(ariaSort(b, 'ret20')).toBe('ascending')
    expect(ariaSort(a, 'change')).toBe('none')
  })
  it('sortRows：按数值排，缺数据始终在最后，不传排序保持原顺序', () => {
    const views = sample().filter(v => v.category === 'broad' || v.code === '518880')
    const desc = sortRows(views, { key: 'ret20', dir: 'desc' })
    expect(desc.map(v => v.rec?.return20SessionsPct ?? null)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, null])
    const asc = sortRows(views, { key: 'ret20', dir: 'asc' })
    expect(asc.map(v => v.rec?.return20SessionsPct ?? null)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, null])
    expect(sortRows(views, null)).toBe(views)
    const byName = sortRows(views, { key: 'name', dir: 'asc' }).map(v => v.displayName)
    expect(byName).toEqual([...byName].sort((x, y) => x.localeCompare(y, 'zh-Hans-CN')))
  })
  it('日涨跌相同时保持清单顺序（稳定排序）', () => {
    const views = sample().filter(v => v.category === 'broad')
    const sorted = sortRows(views, { key: 'change', dir: 'desc' })
    const ups = sorted.filter(v => v.rec!.changePct === 1).map(v => v.code)
    expect(ups).toEqual(views.filter(v => v.rec!.changePct === 1).map(v => v.code))
  })
})

describe('研究笔记备注', () => {
  it('拆出笔记日期，算距今天数，同年只写月日', () => {
    expect(parseRemark('2026-10-13 收盘｜短期下降趋势。')).toEqual({ date: '2026-10-13', text: '短期下降趋势。' })
    expect(parseRemark('没有日期的判断')).toEqual({ date: null, text: '没有日期的判断' })
    expect(daysBetween('2026-10-13', '2026-12-01')).toBe(49)
    expect(shortDate('2026-10-13', '2026-12-01')).toBe('10-13')
    expect(shortDate('2025-10-13', '2026-12-01')).toBe('2025-10-13')
  })
})
