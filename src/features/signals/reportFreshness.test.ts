import { describe, expect, it } from 'vitest'
import { candidateIdentity } from '../candidates/identity'
import { latestReports, outdatedReason, reportFreshness, researchDateOf } from './reportFreshness'
import type { EarningsTrackFile } from '../research-hub/earningsTrack'
import type { EarningsCalendar } from '../earnings/model'

const REFRESHED = '行情 2026-12-21T16:00:01-05:00；核验 2026-12-21T22:29:42.653017+00:00。原研究：'

describe('researchDateOf：只认研究日期', () => {
  it.each([
    ['研究2026-10-07；价格2026-10-06 20:00:00 UTC；期末2026-06-30；公告2026-08-25', '2026-10-07', 'research'],
    ['2026-10-07 研究；价格 32.83 元（腾讯行情，2026-09-30 16:14 最后报价）；财务 2026-06-30 累计（披露 2026-08-26）', '2026-10-07', 'research'],
    ['2026-12-17 首次深度研究，材料截至 2026-12-16。', '2026-12-17', 'research'],
    ['2026-09-30 增补公告复核（按财季比较）；价格锚点 2026-11-06（快照 2026-11-07）', '2026-09-30', 'research'],
    ['价格锚定 2026-09-21/22 美股收盘；研究假设。2026-10-05 复核：评级无变化', '2026-10-05', 'research'],
    ['2026-10-07研究；财务2026前三季度（2026-12-06按2026年第三季度报告更新，原为2026H1）', '2026-10-07', 'research'],
    ['财报核验 2026-10-13；报告期截至 2026-09-05、披露 2026-10-08', '2026-10-13', 'research'],
    ['价格锚定 2026-09-23/24/28 收盘或盘中', '2026-09-28', 'pricing'],
    ['价格 2026-09-29 收盘；财务截至 2026-05-31（单季）', '2026-09-29', 'pricing'],
    ['腾讯自选股 westock，时点 2026-09-21；财务为近 8 个季度滚动口径', '2026-09-21', 'pricing'],
  ])('%s', (text, date, basis) => {
    expect(researchDateOf(text)).toEqual({ date, basis })
    expect(researchDateOf(REFRESHED + text)).toEqual({ date, basis })
  })
  it('行情、核验、财务截至、名单日期都不算；缺失与不存在的日期返回未知', () => {
    for (const text of [undefined, '', REFRESHED, `${REFRESHED}名单纳入 2026-11-27；行情与估值待刷新`,
      '名单采用2026-10-09 持仓代理，2026-10-13核验：101只权益证券', '财务截至 2026-06-30', '研究2026-02-30'])
      expect(researchDateOf(text)).toBeUndefined()
  })
})

const result = { asOf: '2026-11-19', epsActual: 1, revenueActual: null, currency: 'USD', source: 'yahoo', revenuePeriodEnd: null }
const event = (over: object) => ({ market: 'us', code: 'X', name: 'X', date: '2026-11-17', period: 'FY2027Q3', periodEnd: null, forecasts: [], result, ...over })
const track = (...events: object[]) => ({ schemaVersion: 1, asOf: '2026-12-22', events }) as unknown as EarningsTrackFile
const calendar = (...items: object[]) => ({ items }) as unknown as EarningsCalendar
const TODAY = '2026-12-22'

describe('latestReports：只认已披露', () => {
  it('取最近一次有结果的事件；排期与早于披露日的结果不算；ndx 与 us 同一家', () => {
    const m = latestReports(track(event({}), event({ date: '2026-08-20', period: 'FY2027Q2', result: { ...result, asOf: '2026-08-21' } }),
      event({ date: '2026-12-20', result: null }), event({ date: '2026-12-21', result })), null, TODAY)
    expect(m.get('US.X')).toEqual({ date: '2026-11-17', period: 'FY2027Q3' })
    expect(latestReports(track(event({ market: 'ndx' })), null, TODAY).has('US.X')).toBe(true)
  })
  it('追踪文件没有时用日历里的历史披露；未来日期不算', () => {
    const m = latestReports(null, calendar({ market: 'us', code: 'X', date: '2027-01-27', period: 'FY2027Q2', result: null,
      history: [{ date: '2026-07-29', epsActual: 4 }, { date: '2026-10-28', epsActual: 5 }, { date: '2026-12-30', epsActual: 5 }, { date: '2026-12-01', epsActual: null }] }), TODAY)
    expect(m.get('US.X')).toEqual({ date: '2026-10-28', period: null })
  })
  it('窗口外最近披露（持仓公司）也算已披露；更新的追踪结果优先；未来日期不算', () => {
    const only = (rows: object[]) => ({ ...calendar({ market: 'us', code: 'Y', date: '2027-01-27', result: null, history: [] }), disclosed: rows }) as unknown as EarningsCalendar
    const row = { market: 'us', code: 'X', name: 'X', date: '2026-10-28', asOf: TODAY, source: 'yahoo' }
    expect(latestReports(null, only([row]), TODAY).get('US.X')).toEqual({ date: '2026-10-28', period: null })
    expect(latestReports(track(event({})), only([row]), TODAY).get('US.X')?.date).toBe('2026-11-17')
    expect(latestReports(null, only([{ ...row, date: '2027-02-03' }]), TODAY).has('US.X')).toBe(false)
  })
  it('港股、A 股的官方披露日也算已披露，和别的来源取较新的一天', () => {
    const cal = { ...calendar({ market: 'hk', code: '00700', date: '2027-03-17', result: null, history: [{ date: '2026-11-19', epsActual: 5 }] }),
      officialReports: { hk: { '00762': '2026-10-29', '00700': '2026-11-18' }, cn: { '600519': '2026-10-30', '000001': '2027-03-20' } } } as unknown as EarningsCalendar
    const m = latestReports(null, cal, TODAY)
    const of = (market: string, code: string) => m.get(candidateIdentity({ market, code }))?.date
    expect([of('hk', '00762'), of('hk', '00700'), of('cn', '600519'), of('cn', '000001')]).toEqual(['2026-10-29', '2026-11-19', '2026-10-30', undefined])
  })
})

describe('reportFreshness', () => {
  const report = { date: '2026-11-17', period: 'FY2027Q3' }
  const research = (date: string) => ({ date, basis: 'research' as const })
  it('财报晚于研究日 → 未更新；同日或早于 → 不标', () => {
    expect(reportFreshness({ research: research('2026-11-16'), report }).kind).toBe('stale')
    expect(reportFreshness({ research: research('2026-11-17'), report }).kind).toBe('current')
    expect(reportFreshness({ research: research('2026-12-01'), report }).kind).toBe('current')
  })
  it('缺研究日或缺财报日 → 未知', () => {
    expect(reportFreshness({ report }).kind).toBe('unknown')
    expect(reportFreshness({ research: research('2026-09-30') }).kind).toBe('unknown')
    expect(reportFreshness({ report, noteDate: '2026-11-01' }).kind).toBe('unknown')
  })
  it('财报后写了专题笔记 → 单独说明；笔记早于财报仍算未更新', () => {
    expect(reportFreshness({ research: research('2026-09-30'), report, noteDate: '2026-12-06' }).kind).toBe('note')
    expect(reportFreshness({ research: research('2026-09-30'), report, noteDate: '2026-11-01' }).kind).toBe('stale')
  })
})

describe('outdatedReason：早于最近财报的研究不计方向', () => {
  const report = { date: '2026-11-17', period: null }
  const research = { date: '2026-09-30', basis: 'research' as const }
  it('过期时写出财报日与研究日；定价日、笔记日照实标明', () => {
    const stale = reportFreshness({ research, report })
    expect(outdatedReason(stale)).toBe('研究早于最近财报（财报日 2026-11-17 / 研究日 2026-09-30），更新前仅供参考')
    expect(outdatedReason(reportFreshness({ research: { ...research, basis: 'pricing' }, report }))).toContain('研究定价日 2026-09-30')
    expect(outdatedReason(reportFreshness({ research, report, noteDate: '2026-11-01' }), '2026-11-01')).toContain('笔记日 2026-11-01')
  })
  it('当天、晚于财报、日期未知都不算过期', () => {
    expect(outdatedReason(reportFreshness({ research: { ...research, date: report.date }, report }))).toBeUndefined()
    expect(outdatedReason(reportFreshness({ research }))).toBeUndefined()
    expect(outdatedReason(reportFreshness({ report }))).toBeUndefined()
  })
  it('笔记晚于财报：笔记给的数照常计，仍用原研究的那部分算过期', () => {
    const f = reportFreshness({ research, report, noteDate: '2026-12-06' })
    expect(outdatedReason(f, '2026-12-06')).toBeUndefined()
    expect(outdatedReason(f)).toContain('研究日 2026-09-30')
    expect(outdatedReason(reportFreshness({ report, noteDate: '2026-12-06' }))).toBeUndefined()
  })
})
