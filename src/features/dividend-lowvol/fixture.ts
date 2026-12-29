// 测试用的小样本，数字是编的
import type { Constituent, Lookthrough, WeekRow } from './types'

const stock = (over: Partial<Constituent>): Constituent => ({
  code: '600000', name: '样本', board: '银行', cls: 'bank', weight: 0.2, mv: 1e11, pe: 6, pb: 0.6, dy: 0.05, ttm: 1e10, normProfit: 9.5e9,
  sustainRoe: 0.095, payout: 0.3, cashCover: null, growth: 0.017, vp: [0.9, 1.3, 1.7], fairPb: 0.78, bank: { npl: 0.0118, coverage: 2.4, cet1: 0.095, nim: 0.014 }, flags: [], ...over,
})

const weekly: WeekRow[] = Array.from({ length: 161 }, (_, i) => {
  const date = new Date(Date.UTC(2023, 11, 1) + i * 7 * 86_400_000).toISOString().slice(0, 10)
  const vp = 1.2 + Math.sin(i / 14) * 0.45
  const score = Math.max(0, Math.min(100, 50 + (30 * Math.log(vp)) / Math.log(1 / 0.7)))
  return [date, 9000 + i * 14 + Math.sin(i / 6) * 400, score, vp * 0.8, vp, vp * 1.2, 7.4, 4.8, 2.9, 8.3]
})

/** 带外壳，和真实文件一样 */
export function lookthroughFixture(): Lookthrough & { status: 'complete' | 'partial'; [key: string]: unknown } {
  return {
    schemaVersion: 1, source: [{ id: 'sample', url: null, fetchedAt: null }], generatedAt: '2026-12-25T10:00:00.000Z', frequency: 'weekly',
    expectedLagDays: 5, calendar: 'cn', units: {}, currency: 'CNY', status: 'complete',
    asOf: '2026-12-25',
    params: { erp: 0.05, lambda: [0, 0.5, 1], rf: 0.0175 },
    current: {
      date: '2026-12-25', close: 11200, vp: [0.95, 1.28, 1.6], score: [45.7, 70.8, 89.5], fair: [10640, 14336, 17920], impliedErp: [0.047, 0.063, 0.076],
      pe: 7.4, peNormalized: 8.3, peOfficial: 8.57, dy: 0.047, cgb10y: 0.0178, spread: 0.0292, rf: 0.0175, g: 0.015, payout: 0.38,
      pct: { pe: 62, peOfficial: 98.3, dy: 64, spread: 28, vp: 69.6 },
    },
    weekly: weekly.map((w): WeekRow => [...w]),
    sectors: [
      { board: '银行', cls: 'bank', weight: 0.5, vp: 1.35, ttmPe: 6, normPe: 6.4 },
      { board: '煤炭开采', cls: 'cyclical', weight: 0.2, vp: 0.9, ttmPe: 11, normPe: 14 },
    ],
    constituents: [
      stock({ code: '601009', name: '南京银行', weight: 0.3 }),
      stock({ code: '601229', name: '上海银行', weight: 0.2, vp: [1.1, 1.5, 1.9] }),
      stock({ code: '601088', name: '中国神华', board: '煤炭开采', cls: 'cyclical', weight: 0.2, pe: 14, pb: 1.9, normProfit: 7.8e9, cashCover: 1, fairPb: null, bank: null, vp: [0.6, 0.7, 0.8] }),
      stock({ code: '600900', name: '长江电力', board: '电力', cls: 'infra', weight: 0.16, normProfit: 1e10, cashCover: 0.72, fairPb: null, bank: null, vp: [0.7, 0.9, 1.1] }),
      stock({ code: '000651', name: '格力电器', board: '家电', cls: 'general', weight: 0.14, normProfit: 1.2e10, cashCover: 1, fairPb: null, bank: null, vp: [1.2, 1.6, 2], flags: ['现金检验缺数据或分母非正'] }),
    ],
    drift: {
      snapshots: [
        { date: '2019-06-28', sectors: [{ board: '银行', weight: 0.2 }, { board: '房地产', weight: 0.15 }, { board: '煤炭开采', weight: 0.08 }], fairPe: 11.2 },
        { date: '2026-12-25', sectors: [{ board: '银行', weight: 0.5 }, { board: '煤炭开采', weight: 0.2 }], fairPe: 9.6 },
      ],
      turnover: [{ date: '2025-12-15', weightReplaced: 0.2, namesReplaced: 9 }, { date: '2026-12-14', weightReplaced: 0.31, namesReplaced: 14 }],
    },
    sensitivity: { erp: [4, 5, 6, 7], lambda: [0, 0.5, 1], vp: [[1.2, 1.6, 2], [0.95, 1.28, 1.6], [0.8, 1.05, 1.3], [0.7, 0.9, 1.1]] },
    afterwards: { horizonWeeks: 52, buckets: [
      { label: '≥80', weeks: 30, medianTr: 0.18, worstTr: 0.02, bestTr: 0.35 },
      { label: '50–80', weeks: 120, medianTr: 0.11, worstTr: -0.08, bestTr: 0.3 },
      { label: '20–50', weeks: 90, medianTr: 0.06, worstTr: -0.12, bestTr: 0.22 },
      { label: '<20', weeks: 0, medianTr: null, worstTr: null, bestTr: null },
    ] },
    checks: { peVsOfficial: { medianAbsPct: 2.1, maxAbsPct: 6.3 }, stale: [], dropped: [], weightSource: { type: 'basket', date: '2026-12-25' } },
  }
}
