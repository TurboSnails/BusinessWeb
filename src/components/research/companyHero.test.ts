import { describe, expect, it } from 'vitest'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import type { ReportFreshness } from '../../features/signals/reportFreshness'
import { heroScenario, heroStatus, signedPct, splitPrice, splitRating, type HeroScenarioInput } from './companyHero'
import { formatMoneyAmount, type HeaderScenarioBundle, type ScenarioEntry } from './scenarioPrices'

const pt = (label: string, value: number): ScenarioEntry => ({ label, display: formatMoneyAmount(value, 'USD'), parsed: { kind: 'point', value, display: String(value) } })
const bundle = (over: Partial<HeaderScenarioBundle> = {}): HeaderScenarioBundle => ({
  source: 'valuation', title: '', triple: { bear: pt('低', 307.8), base: pt('基准', 550), bull: pt('高', 710.5) },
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
    expect(signedPct(v.odds!.toBear)).toBe('−32.9%')
    expect(v.odds!.ratio!.toFixed(2)).toBe('0.60')
    expect(v.odds!.threshold).toBe((550 + 2 * 307.8) / 3)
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
  it('没有情景价：none；情景是区间：画条但不算倍数', () => {
    expect(run({ bundle: bundle({ source: 'none', triple: {} }) }).mode).toBe('none')
    const range: ScenarioEntry = { label: '基准', display: '$500–600', parsed: { kind: 'range', low: 500, high: 600, display: '$500–600' } }
    const v = run({ bundle: bundle({ triple: { ...bundle().triple, base: range } }) })
    expect([v.mode, v.odds]).toEqual(['full', undefined])
  })
  it('现价在区间外：不算倍数，写明原因', () => {
    const at = (price: number) => run({ price, bundle: bundle({ price }) }).odds!
    expect(at(600)).toMatchObject({ ratio: null, note: '现价已经到了正常价，往上没有空间' })
    expect(at(300)).toMatchObject({ ratio: null, note: '现价已到或低于悲观价，要重新估' })
  })
  it('估值记录的价格与页首现价不同：不给赔率', () => {
    expect(run({ price: 500 })).toMatchObject({ mode: 'muted' })
  })
})

it('研究状态：过期与未知都写明', () => {
  expect(heroStatus(current).text).toBe('已含最近财报')
  expect(heroStatus(stale)).toEqual({ text: '财报后未更新', tone: 'warn' })
  expect(heroStatus({ kind: 'unknown' }).text).toBe('没查到财报日，未核对')
  expect(heroStatus({ kind: 'unknown' }, 'failed')).toEqual({ text: '财报日期没读到，无法确认', tone: 'warn' })
  expect(heroStatus(stale, 'loading').text).toBe('正在核对')
})

it('评级与价格拆分', () => {
  expect(splitRating('条件关注（好公司，当前价赔率不足）')).toEqual({ label: '条件关注', note: '好公司，现在还不够便宜' })
  expect(splitRating('H 股：条件关注；A 股：不追价')).toEqual({ label: 'H 股：条件关注；A 股：不追价' })
  expect(splitPrice(458.76, 'USD')).toEqual({ prefix: '$', whole: '458', fraction: '.76', suffix: '' })
  expect(splitPrice(1500.93, 'CNY')).toEqual({ prefix: '', whole: '1,500', fraction: '.93', suffix: '元' })
  expect(signedPct(0.0001)).toBe('0.0%')
})

describe('赔率只在研究有效、现价有效、币种单位一致时出现', () => {
  const reports = {
    loading: { freshness: { kind: 'unknown' } as ReportFreshness, freshnessStatus: 'loading' as const },
    failed: { freshness: { kind: 'unknown' } as ReportFreshness, freshnessStatus: 'failed' as const },
    stale: { freshness: stale, freshnessStatus: 'ready' as const },
    current: { freshness: current, freshnessStatus: 'ready' as const },
  }
  const why = { loading: '正在核对', failed: '财报日期没读到，无法确认研究是否过期，情景只作参考', stale: '财报以前' }
  const rows = (Object.keys(reports) as (keyof typeof reports)[]).flatMap(report =>
    (['undated', 'future', 'present'] as const).flatMap(timing => [false, true].map(priceStale => ({ report, timing, priceStale }))))

  it.each(rows)('财报日期 $report × 估值 $timing × 行情过期 $priceStale', ({ report, timing, priceStale }) => {
    const v = run({ ...reports[report], timing, priceStale })
    if (timing === 'undated') {
      expect(v.mode).toBe('text')
      expect(v.reason).toContain('没写哪年能到这个价')
      expect(v.odds).toBeUndefined()
    } else if (report === 'current' && !priceStale) {
      expect(v.mode).toBe('full')
      expect(v.odds).toBeDefined()
    } else {
      expect(v.mode).toBe('muted')
      expect(v.reason).toContain(report === 'current' ? '现价已过期' : why[report])
      expect(v.odds).toBeUndefined()
    }
    // 币种不同、单位相差 10 倍以上：任何组合都不给赔率
    expect(run({ ...reports[report], timing, priceStale, quoteCurrency: 'HKD' }).odds).toBeUndefined()
    expect(run({ ...reports[report], timing, priceStale, price: 9.8, bundle: bundle({ price: 9.8 }) }).odds).toBeUndefined()
  })
  it('财报数据只读到一份，但这家公司已能判断新旧：照判断结果来', () => {
    expect(run({ freshnessStatus: 'failed' }).mode).toBe('full')
    expect(run({ freshness: stale, freshnessStatus: 'failed' }).reason).toContain('财报以前')
  })
  it('笔记情景不受综合估值的时点影响', () => {
    expect(run({ bundle: bundle({ source: 'note' }), timing: 'undated' }).mode).toBe('full')
  })
})
