import { describe, expect, it } from 'vitest'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import type { ReportFreshness } from '../../features/signals/reportFreshness'
import { heroScenario, heroStatus, keyFigures, signedPct, splitPrice, splitRating, type HeroScenarioInput } from './companyHero'
import { formatMoneyAmount, type HeaderScenarioBundle, type ScenarioEntry } from './scenarioPrices'

const pt = (label: string, value: number): ScenarioEntry => ({ label, display: formatMoneyAmount(value, 'USD'), parsed: { kind: 'point', value, display: String(value) } })
const bundle = (over: Partial<HeaderScenarioBundle> = {}): HeaderScenarioBundle => ({
  source: 'valuation', title: '', triple: { bear: pt('低', 361), base: pt('基准', 550), bull: pt('高', 710.5) },
  price: 458.76, baseValue: 550, premiumLabel: '', currency: 'USD', sourceLabel: '研究情景 · 2026-12-22', ...over,
})
const report = { date: '2026-11-17', period: 'FY2027Q3' }
const research = { date: '2026-09-30', basis: 'research' as const }
const stale: ReportFreshness = { kind: 'stale', research, report }
const noted: ReportFreshness = { kind: 'note', research, report, noteDate: '2026-12-06' }
const current: ReportFreshness = { kind: 'current', research: { ...research, date: '2026-12-22' }, report }
const run = (over: Partial<HeroScenarioInput> = {}) => heroScenario({ bundle: bundle(), price: 458.76, quoteCurrency: 'USD', freshness: current, freshnessStatus: 'ready', ...over })

describe('heroScenario：哪些数可以当结论突出', () => {
  it('研究不早于财报：给区间条、赔率与 2:1 门槛', () => {
    const v = run()
    expect(v.mode).toBe('full')
    expect(signedPct(v.odds!.toBase)).toBe('+19.9%')
    expect(signedPct(v.odds!.toBear)).toBe('−21.3%')
    expect(v.odds!.ratio!.toFixed(2)).toBe('0.93')
    expect(v.odds!.threshold).toBe(424)
  })
  it('研究早于财报、现价过期、仍在核对：淡化且不给赔率', () => {
    for (const over of [{ freshness: stale }, { freshness: noted }, { priceStale: true }, { freshnessStatus: 'loading' as const }]) {
      const v = run(over)
      expect(v.mode).toBe('muted')
      expect(v.reason).toBeTruthy()
      expect(v.odds).toBeUndefined()
    }
  })
  it('专题笔记晚于财报：笔记情景照常；笔记也早于财报时淡化', () => {
    const note = bundle({ source: 'note' })
    expect(run({ bundle: note, freshness: noted, noteDate: '2026-12-06' }).mode).toBe('full')
    expect(run({ bundle: note, freshness: { ...stale, noteDate: '2026-11-01' }, noteDate: '2026-11-01' }).mode).toBe('muted')
  })
  it('估值不可信、币种不同、单位不同、缺现价、缺一档：只写数字', () => {
    expect(run({ bundle: bundle({ source: 'valuation-unreliable', unreliableReasons: [{ code: 'gap', short: '现价与基准相差过大', text: '' }] }) })).toEqual({ mode: 'text', reason: '现价与基准相差过大' })
    expect(run({ quoteCurrency: 'HKD' }).reason).toContain('情景价按美元计，现价按港元计')
    expect(run({ quoteCurrency: 'GBp' }).reason).toContain('便士')
    expect(run({ price: 9.8, bundle: bundle({ price: 9.8 }) }).reason).toContain('单位可能不同')
    expect(run({ price: undefined }).mode).toBe('text')
    expect(run({ bundle: bundle({ triple: { base: pt('基准', 550) } }) }).mode).toBe('text')
  })
  it('原研究情景以情景价自带的币种为准', () => {
    const hkd = [{ price: { status: 'ok', value: 550, currency: 'HKD' } as ScenarioPrice }]
    expect(run({ bundle: bundle({ source: 'research' }), scenarios: hkd }).mode).toBe('text')
  })
  it('没有情景价：none；情景是区间：画条但不算盈亏比', () => {
    expect(run({ bundle: bundle({ source: 'none', triple: {} }) }).mode).toBe('none')
    const range: ScenarioEntry = { label: '基准', display: '$500–600', parsed: { kind: 'range', low: 500, high: 600, display: '$500–600' } }
    const v = run({ bundle: bundle({ triple: { ...bundle().triple, base: range } }) })
    expect([v.mode, v.odds]).toEqual(['full', undefined])
  })
  it('现价在区间外：没有盈亏比，写明原因', () => {
    const at = (price: number) => run({ price, bundle: bundle({ price }) }).odds!
    expect(at(600)).toMatchObject({ ratio: null, note: '现价已到或高于基准，没有盈亏比' })
    expect(at(300)).toMatchObject({ ratio: null, note: '现价已到或低于悲观，情景待重估' })
  })
  it('估值记录的价格与页首现价不同：不给赔率', () => {
    expect(run({ price: 500 })).toMatchObject({ mode: 'muted' })
  })
})

it('研究状态：过期与未知都写明', () => {
  expect(heroStatus(current).text).toBe('已含最近财报')
  expect(heroStatus(stale)).toEqual({ text: '财报后未更新', tone: 'warn' })
  expect(heroStatus({ kind: 'unknown' }).text).toBe('未知')
  expect(heroStatus({ kind: 'unknown' }, 'failed').text).toBe('财报日没有读全')
  expect(heroStatus(stale, 'loading').text).toBe('正在核对')
})

it('评级与价格拆分', () => {
  expect(splitRating('条件关注（好公司，当前价赔率不足）')).toEqual({ label: '条件关注', note: '好公司，当前价赔率不足' })
  expect(splitRating('H 股：条件关注；A 股：不追价')).toEqual({ label: 'H 股：条件关注；A 股：不追价' })
  expect(splitPrice(458.76, 'USD')).toEqual({ prefix: '$', whole: '458', fraction: '.76', suffix: '' })
  expect(splitPrice(1500.93, 'CNY')).toEqual({ prefix: '', whole: '1,500', fraction: '.93', suffix: '元' })
  expect(signedPct(0.0001)).toBe('0.0%')
})

it('关键数字只取原表的财务指标，缺失的不列', () => {
  const figs = keyFigures([
    ['价格锚点', 'US$458.76'],
    ['一季度收入', '922.79 亿美元（+19%）'],
    ['现金流', '经营现金流 580.00 亿，购置固定资产 393.67 亿，自由现金流 186.33 亿美元'],
    ['质量与杠杆', '负债/资产 28.5%；流动比率 4.59；FCF [MISSING]'],
  ])
  expect(figs.map(f => `${f.label} ${f.value} ${f.change ?? ''}`.trim())).toEqual(['一季度收入 922.79 亿美元 +19%', '经营现金流 580.00 亿', '购置固定资产 393.67 亿', '自由现金流 186.33 亿美元'])
})

it('对比期的旧数不当本期关键数字', () => {
  const figs = keyFigures([['三季度收入', '14,942.4 亿新台币（+50.9%）'], ['毛利率', '本季 66.4%（二季度 67.7%），上年同期毛利率 59.5%']])
  expect(figs.map(f => f.value)).toContain('14,942.4 亿新台币')
  expect(figs.some(f => f.value === '59.5%')).toBe(false)
})
