import { describe, expect, it } from 'vitest'
import { earningsSoon, earningsSoonText, type EarningsEntryLike } from './earningsSoon'
import type { CandidateItem } from './validation'

const cand = (market: CandidateItem['market'], code: string): CandidateItem => ({ market, code, addedAt: '2026-11-01T00:00:00Z' })
const e = (over: Partial<EarningsEntryLike>): EarningsEntryLike => ({ market: 'us', code: 'NVDA', name: '英伟达', date: '2026-11-17', time: 'amc', confirmed: true, period: 'FY2027Q3', dateSource: 'yahoo', ...over })
/** 美东上午 / 港股傍晚同一天：12:00Z 避开两地日切 */
const atUsDay = (day: string) => new Date(`${day}T12:00:00Z`)

describe('候选池「财报临近」', () => {
  it('只列候选公司、未来 N 天内（含今天）的财报，按日期排序；跨 us / ndx、港股代码位数都能对上', () => {
    const out = earningsSoon(
      [cand('ndx', 'NVDA'), cand('hk', '0700'), cand('cn', '600519'), cand('us', 'AAPL')],
      [e({}), e({ market: 'hk', code: '00700', name: '腾讯控股', date: '2026-11-14', time: 'unknown', confirmed: true, dateSource: 'hkex' }), e({ market: 'cn', code: '600519', name: '贵州茅台', date: '2026-12-30' }), e({ code: 'MSFT', date: '2026-11-15' }), e({ code: 'AAPL', date: '2026-11-13' })],
      atUsDay('2026-11-14'), 14,
    )
    expect(out.map(x => [x.market, x.code, x.date, x.daysUntil])).toEqual([['hk', '0700', '2026-11-14', 0], ['ndx', 'NVDA', '2026-11-17', 3]])
  })

  it('同一家只取最近一次；文字写明日期是否确认', () => {
    const out = earningsSoon([cand('us', 'NVDA')], [e({ date: '2026-11-25', confirmed: false }), e({ date: '2026-11-17' })], atUsDay('2026-11-16'))
    expect(out).toHaveLength(1)
    expect(earningsSoonText(out[0])).toBe('11-17 盘后公布 FY2027Q3（明天，已确认）')
    expect(earningsSoonText({ ...out[0], confirmed: false, time: 'unknown', daysUntil: 5, period: null })).toBe('11-17公布（5 天后，日期为预估）')
  })

  it('已核实披露的不进临近；过期无结果也不进', () => {
    const reported = e({
      code: 'JBL', name: '捷普', date: '2026-11-16', confirmed: true,
      result: { epsActual: 1.2, revenueActual: null, revenuePeriodEnd: null },
    })
    const past = e({ code: 'LEN', name: '莱纳', date: '2026-11-15', confirmed: true, result: null })
    const out = earningsSoon(
      [cand('us', 'JBL'), cand('us', 'LEN'), cand('us', 'NVDA')],
      [reported, past, e({})],
      atUsDay('2026-11-16'),
    )
    expect(out.map(x => x.code)).toEqual(['NVDA'])
  })

  it('北京已入周六、美东仍周五：美股按美东当地日仍算今天', () => {
    // 2026-11-14T02:00Z = 北京周六、美东周五 11-13
    const fri = e({ code: 'FRI', name: '周五公司', date: '2026-11-13', time: 'amc' })
    const out = earningsSoon([cand('us', 'FRI')], [fri], new Date('2026-11-14T02:00:00Z'))
    expect(out).toHaveLength(1)
    expect(out[0].daysUntil).toBe(0)
  })
})
