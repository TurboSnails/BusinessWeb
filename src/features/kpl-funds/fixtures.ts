import type { FlowRow, KplFundsData, KplFundsHistory } from './model'
// 仅供测试的虚构数据，不作为公开行情文件。
export function fundsFixture(): KplFundsData {
  const rows = (count: number, direction: number, industry = false): FlowRow[] => Array.from({ length: count }, (_, i) => ({ code: industry ? `BK${String(i).padStart(4, '0')}` : String(i + 1).padStart(6, '0'), name: `${industry ? '行业' : '样本'}${i + 1}`, pct: i ? null : 2.5 * direction, main: (count - i) * 1e8 * direction, mainRatio: 5 * direction, superLarge: null, large: 1e8 * direction, amount: 8e8, industry: industry ? null : '测试行业' }))
  return { version: 1, asOf: '2026-11-17', generatedAt: '2026-11-17T08:00:00Z', history: [{ date: '2026-11-16', main: null, small: null, medium: null, large: null, superLarge: null }, { date: '2026-11-17', main: -2e8, small: 1e8, medium: 1e8, large: -1e8, superLarge: -1e8 }], stocks: { inflow: rows(30, 1), outflow: rows(30, -1) }, industries: { inflow: rows(15, 1, true), outflow: rows(15, -1, true) }, sources: [{ label: '东方财富', url: 'https://push2.eastmoney.com/api/qt/clist/get' }] }
}

/** 结构对齐 data-raw/kpl-funds/history-only/kpl-funds.json；数字为测试用虚构值。 */
export function fundsHistoryFixture(overrides: Partial<Pick<KplFundsHistory, 'asOf' | 'generatedAt' | 'history'>> = {}): KplFundsHistory {
  const asOf = overrides.asOf ?? '2026-12-01'
  const history = overrides.history ?? [
    { date: '2026-11-17', main: -2e8, small: 1e8, medium: 1e8, large: -1e8, superLarge: -1e8 },
    { date: asOf, main: -5e8, small: 2e8, medium: 1e8, large: -3e8, superLarge: -2e8 },
  ]
  return {
    version: 1,
    asOf,
    generatedAt: overrides.generatedAt ?? '2026-12-01T08:00:00Z',
    history,
    stocks: { inflow: [], outflow: [] },
    industries: { inflow: [], outflow: [] },
    unavailable: { rankings: '个股和行业主力资金排行暂不可用，历史曲线仍按交易日更新。' },
    sources: [{ id: 'eastmoney-market-funds', label: '东方财富 · 沪深资金历史', url: 'https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get' }],
  }
}
