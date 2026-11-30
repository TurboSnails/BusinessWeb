// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groupMetrics, metricGroupOf, parseMetric, splitTop, valueToneOf, type MetricRow } from './keyMetrics'
import { datasetPayload } from '../../utils/datasetEnvelope'

describe('splitTop：只在括号外切分', () => {
  it('括注里的分号不算分隔', () => {
    expect(splitTop('US$140.54（2026-11-27；腾讯延迟行情）；供应商', /；/)).toEqual(['US$140.54（2026-11-27；腾讯延迟行情）', '供应商'])
  })
  it('「 / 」分隔需要两侧空格，负债/资产 不切', () => {
    expect(splitTop('$9.45bn（+30.6%） / $2.64bn', /\s+\/\s+/)).toEqual(['$9.45bn（+30.6%）', '$2.64bn'])
    expect(splitTop('负债/资产 32.7%', /\s+\/\s+/)).toEqual(['负债/资产 32.7%'])
  })
})

describe('metricGroupOf：按标签归组', () => {
  it.each([
    ['价格锚点', 'quote'], ['本轮供应商52周区间', 'quote'], ['证券单位', 'quote'],
    ['本轮供应商 TTM PE', 'valuation'], ['估值', 'valuation'], ['估值（TTM / 动态）', 'valuation'], ['账面价值', 'valuation'],
    ['TTM 营收 / 净利', 'financials'], ['最新季（2026-08-01）', 'financials'], ['质量与杠杆', 'financials'], ['2026H1 归母 / 扣非', 'financials'],
    ['Bear / Base / Bull', 'scenario'],
    ['研究复核', 'review'], ['人工复核（2026-09-30）', 'review'], ['圆桌复核日期', 'review'], ['估值认证', 'review'], ['财报期', 'review'], ['待补证据', 'review'],
    ['行情核验时间', 'archive'], ['研究与模型状态', 'archive'], ['本轮供应商估值时间', 'archive'], ['上轮价格锚点（原研究口径）', 'archive'],
    ['上轮估值方法一：扣非 PE 三情景（原研究口径）', 'archive'], ['行情与外汇来源', 'archive'],
    ['完全没见过的标签', 'other'],
  ])('%s → %s', (label, id) => expect(metricGroupOf(label)).toBe(id))
})

describe('parseMetric：主数值 + 弱化备注 + 子项', () => {
  it('价格锚点：首个括注成为备注', () => {
    const r = parseMetric('价格锚点', 'US$140.54（2026-11-27T13:00:01-05:00；腾讯延迟行情；供应商最后报价，非交易所认证收盘）')
    expect(r).toMatchObject({ kind: 'figure', value: 'US$140.54', note: '2026-11-27T13:00:01-05:00；腾讯延迟行情；供应商最后报价，非交易所认证收盘', parts: [] })
  })
  it('首个「；」之后是备注', () => {
    expect(parseMetric('本轮供应商 TTM PE', '46.23×；供应商滚动口径，需核实原文')).toMatchObject({ value: '46.23×', note: '供应商滚动口径，需核实原文' })
    expect(parseMetric('本轮供应商52周区间', 'USD 70.69–329.88；供应商统计')).toMatchObject({ value: 'USD 70.69–329.88', note: '供应商统计' })
  })
  it('「A / B」标签配「a / b」数值拆成子项，括注涨跌幅单列', () => {
    const r = parseMetric('TTM 营收 / 净利', '$9.45bn（+30.6%） / $2.64bn')
    expect(r.value).toBeUndefined()
    expect(r.parts).toEqual([{ label: 'TTM 营收', value: '$9.45bn', change: '+30.6%' }, { label: '净利', value: '$2.64bn' }])
    expect(parseMetric('Bear / Base / Bull', '$37 / $145 / $206').parts.map(p => [p.label, p.value])).toEqual([['Bear', '$37'], ['Base', '$145'], ['Bull', '$206']])
  })
  it('多段「标签 数值」拆成子项，[MISSING] 也算数值', () => {
    const q = parseMetric('最新季（2026-08-01）', '营收 $2.74bn（+36.5%）；净利 $308m；毛利率 53.1%；净利率 11.2%')
    expect(q.parts.map(p => `${p.label}=${p.value}${p.change ?? ''}`)).toEqual(['营收=$2.74bn+36.5%', '净利=$308m', '毛利率=53.1%', '净利率=11.2%'])
    const lev = parseMetric('质量与杠杆', '负债/资产 32.7%；流动比率 3.17；FCF [MISSING]')
    expect(lev.parts.map(p => p.label)).toEqual(['负债/资产', '流动比率', 'FCF'])
    expect(lev.parts[2].value).toBe('[MISSING]')
  })
  it('主数值后面跟子项，括注说明进子项备注', () => {
    const r = parseMetric('扣非 TTM（上年 + H1 − 上年 H1）', '813.67 亿元；归母 TTM 814.34 亿元；PE(扣非 TTM) 19.3×')
    expect(r.value).toBe('813.67 亿元')
    expect(r.parts.map(p => p.label)).toEqual(['归母 TTM', 'PE(扣非 TTM)'])
    const v = parseMetric('估值', 'PE(TTM 推算) 86.9×（TTM 稀释 EPS 3.03）；最新季年化 199.4×；同板块中位 29.1×')
    expect(v.parts[0]).toEqual({ label: 'PE(TTM 推算)', value: '86.9×', note: 'TTM 稀释 EPS 3.03' })
  })
  it('拆不开的句子整段作为说明，不硬拆', () => {
    expect(parseMetric('证券单位', '1 ADS = 8 股普通股；实施日期仍需桥接')).toMatchObject({ kind: 'text', note: '1 ADS = 8 股普通股；实施日期仍需桥接' })
    expect(parseMetric('原件财务核读', '季度集团净利RMB10,444m；云外部收入增长45%')).toMatchObject({ kind: 'text' })
    // 标签里自带数值说明是一句话，不当「标签 数值」
    const r = parseMetric('赔率', '0.42:1（未达 2:1）；上行 +20.6%、下行 −49.2%')
    expect(r.parts.map(p => p.label)).toEqual(['上行', '下行'])
  })
})

describe('groupMetrics', () => {
  it('组按固定顺序，组内保持原顺序；复核与存档只给原文；空组不出现', () => {
    const groups = groupMetrics([
      ['行情核验时间', '2026-11-27T22:30:09；原始证据 research/x.json'],
      ['Bear / Base / Bull', '$37 / $145 / $206'],
      ['价格锚点', 'US$140.54（腾讯）'],
      ['人工复核', '2026-10-05：中标合同'],
      ['神秘指标', '42'],
    ])
    expect(groups.map(g => g.title)).toEqual(['行情', '情景', '研究复核', '其他', '口径与存档'])
    const archive = groups.at(-1)!.rows[0]
    expect(archive).toMatchObject({ kind: 'text', note: '2026-11-27T22:30:09；原始证据 research/x.json' })
  })
})

describe('valueToneOf：只有变动类指标着色', () => {
  it('同比 +1.3% 着色，净利率 -1.7% 不着色', () => {
    expect(valueToneOf('同比', '+1.3%')).toBe('up')
    expect(valueToneOf('营收同比', '−4%')).toBe('down')
    expect(valueToneOf('净利率', '-1.7%')).toBeUndefined()
  })
})

// 不丢信息：仓库全部公司的每条指标，拆开后的所有片段合起来与原文字符一致（忽略分隔符与括号）
describe('真实数据：不丢信息', () => {
  const strip = (t: string): string => [...t.replace(/[；;、（）()/\s]/g, '')].sort().join('')
  const pieces = (r: MetricRow): string => [r.value, r.change, r.note, ...r.parts.flatMap(p => [p.label, p.value, p.change, p.note])].filter(Boolean).join('')
  const labelOnly = (r: MetricRow): string => r.parts.map(p => p.label).join('')
  for (const market of ['us', 'cn', 'hk', 'adr']) {
    it(`${market}.json`, () => {
      const list = datasetPayload<{ code: string; metrics: [string, string][] }[]>(JSON.parse(readFileSync(`public/data/${market}.json`, 'utf8')))
      let n = 0
      for (const c of list) {
        const rows = groupMetrics(c.metrics).flatMap(g => g.rows)
        expect(rows.length, c.code).toBe(c.metrics.length)
        for (const r of rows) {
          // 「A / B」拆分时子项名来自行标签而非数值：期望值里补上这些子项名
          const names = r.label.replace(/（[^（）]*）$/, '').split(/\s*\/\s*/)
          const slashed = names.length === r.parts.length && names.every((x, i) => x === r.parts[i].label)
          expect(strip(pieces(r)), `${c.code} ${r.label}`).toBe(strip(slashed ? r.raw + labelOnly(r) : r.raw))
          n++
        }
      }
      expect(n).toBeGreaterThan(0)
    })
  }
})
