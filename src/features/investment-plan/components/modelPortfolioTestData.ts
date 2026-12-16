// 组件测试共用的虚构价格与汇率（不对应真实行情）
import type { PriceSeries } from '../modelPortfolio'

export const DAY0 = '2026-11-25'
export const DAY1 = '2026-11-26'
export const DAY = '2026-11-27'
const ser = (vals: [number, number, number]): PriceSeries => ({ dates: [DAY0, DAY1, DAY], adjClose: [...vals] })

export const TEST_BOOK: Record<string, PriceSeries> = {
  MSFT: ser([400, 405, 412.35]),
  GOOGL: ser([170, 175, 180.5]),
  GLD: ser([250, 249, 250.1]),
  'BTC-USD': { dates: [DAY0, DAY1, DAY, '2026-11-28'], adjClose: [90000, 92000, 95123.4, 96000] },
  QQQ: ser([500, 505, 510]),
  SPY: ser([600, 603, 606]),
}
export const TEST_NAMES: Record<string, string> = { MSFT: '微软', GOOGL: '谷歌 A', GLD: 'SPDR 黄金 ETF', 'BTC-USD': '比特币（美元计价）', QQQ: 'Invesco 纳指 100 ETF', SPY: 'SPDR 标普 500 ETF' }

export const priceDataMock = {
  loadPriceIndex: async () => ({
    schemaVersion: 1,
    generatedAt: '',
    items: Object.entries(TEST_NAMES).map(([symbol, name]) => ({ symbol, name })),
  }),
  loadPriceBook: async (symbols: string[]) => {
    const s = symbols[0]
    if (!TEST_BOOK[s]) throw new Error('missing')
    return { [s]: TEST_BOOK[s] }
  },
}

export const TEST_FX = {
  base: 'CNY' as const,
  date: DAY,
  rates: { USD: { cny: 7.1, date: DAY, source: 'cfets-ccpr' as const } },
  history: { dates: [DAY0, DAY1, DAY], series: { USD: [7.1, 7.1, 7.1] } },
}

/** 页面测试用：顶部「作者持仓」换成虚构组合（vi.mock('…/ownerPortfolio', () => FAKE_OWNER_MODULE)） */
const fakeRow = (id: string, label: string, code: string | null, shares: string | null, usd: string, tag: string) => ({
  id,
  label,
  mark: { value: { currency: 'CNY' as const, amount: (Number(usd) * 7.1).toFixed(2) }, asOf: DAY0, source: 'manual' as const, verifiedAt: '2026-11-25T21:00:00.000Z' },
  instrument: code ? { market: 'us' as const, code } : null,
  candidateRef: null,
  riskTags: [tag],
  exposure: { currency: null, market: null, sector: null },
  holding: { currency: 'USD' as const, amount: usd, cost: usd, shares, fx: { rate: '7.1', asOf: DAY0, source: 'cfets-ccpr' as const } },
})
export const FAKE_OWNER_ROWS = [
  fakeRow('o-msft', 'MSFT 微软', 'MSFT', '10', '4000.00', '科技'),
  fakeRow('o-googl', 'GOOGL 谷歌', 'GOOGL', '20', '3400.00', '科技'),
  fakeRow('o-btc', 'BTC 比特币', null, '0.1', '9000.00', '加密'),
  fakeRow('o-cash', '美元现金（建仓余数）', null, null, '1000.00', '现金'),
]
/** 「仓位控制建议」用的档位与主题（对应上面的虚构持仓） */
export const FAKE_OWNER_LINES = [
  { code: 'MSFT', name: '微软', theme: '科技', tier: 1, target: 14 },
  { code: 'GOOGL', name: '谷歌', theme: '科技', tier: 3, target: 9 },
  { code: 'BTC', name: '比特币', theme: '加密', tier: 2, target: 12, kind: 'crypto' as const },
]
export const fakeOwnerModule = async () => {
  const { createEmptyPlan } = await import('../types')
  return {
    ownerPlanDocument: () => ({ ...createEmptyPlan('2026-11-25T21:00:00.000Z', 'owner-fake'), research: FAKE_OWNER_ROWS.map(r => ({ ...r })) }),
    ownerTiers: () => ({}),
    CHINA_RESERVE: { label: '中概股', tier: 2, target: 0, budgetUsd: 0 },
    OWNER_SLOTS: [], CHINA_OPTIONS: [], OBSERVATION_ROOM: [], OWNER_CUTOFF: DAY0,
    OWNER_CASH_USD: '1000.00', OWNER_TIER_LABEL: {},
    OWNER_START: DAY0, OWNER_ENTRY: null,
    OWNER_CAPITAL_USD: 17400,
    OWNER_LINES: FAKE_OWNER_LINES,
  }
}
