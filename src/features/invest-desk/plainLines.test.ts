import { describe, expect, it } from 'vitest'
import { cnObservationPlain } from './CnObservation'
import { moneyCreditPlain } from './MoneyCreditPanel'

type Cn = NonNullable<Parameters<typeof cnObservationPlain>[0]>
type Credit = NonNullable<Parameters<typeof moneyCreditPlain>[0]>
const cn = (spread: number, date = '2026-12-23') => ({ dividend: { latest: { date, spread }, history: [] }, quadrant: [] }) as unknown as Cn
const credit = (firm: number[], home: number[], extra = {}) =>
  ({ months: firm.map((f, i) => ({ month: `2026-${String(i + 8).padStart(2, '0')}`, firm: f, home: home[i] })), ...extra }) as unknown as Credit

describe('仪表盘两块折叠起来时的一句话', () => {
  it('A 股补充观察：没有数据、数据旧了、分红多还是少，各说各的', () => {
    expect(cnObservationPlain(undefined, '2026-12-24')).toBe('分红和国债的数据还没凑齐。只供参考，不用动仓位。')
    expect(cnObservationPlain(cn(1.2, '2026-12-10'), '2026-12-24')).toBe('分红和国债的数据停在 2026-12-10，先不看。')
    expect(cnObservationPlain(cn(1.2), '2026-12-24')).toMatch(/比国债利息多 1\.20? 个百分点.*不用动仓位/)
    expect(cnObservationPlain(cn(-0.3), '2026-12-24')).toContain('比国债利息少 0.3')
  })

  it('货币与信用：和三个月前比；旧数据和失败的数据不下判断', () => {
    expect(moneyCreditPlain(undefined, '2026-12-24')).toContain('还没有')
    expect(moneyCreditPlain(credit([8, 8, 8, 9], [3, 3, 3, 2]), '2026-12-24')).toBe('和 3 个月前比，企业借钱变快了，居民借钱变慢了。只供参考，不用动仓位。')
    expect(moneyCreditPlain(credit([8, 8, 8, 8], [3, 3, 3, 2]), '2026-12-24')).toContain('企业借钱没变，')
    expect(moneyCreditPlain(credit([8, 8, 8, 9], [3, 3, 3, 2], { failed: true }), '2026-12-24')).toBe('数据停在 2026 年 11 月，先不看。')
    expect(moneyCreditPlain(credit([8, 8, 8, 9], [3, 3, 3, 2]), '2027-04-01')).toContain('先不看')
    expect(moneyCreditPlain(credit([9], [3]), '2026-09-01')).toContain('还没凑齐')
  })
})
