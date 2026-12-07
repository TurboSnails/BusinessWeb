import type { Alerts, Backtest, Forward, Ranking } from './types'

export const OLD: Ranking = {
  rankDate: '2026-11-30', recordedAt: '2026-11-30T07:41:00Z',
  picks: [['127110', '广核转债', 132.5, 15, 147.5], ['123091', '长海转债', 110.9, 6, 116.9]],
}
export const NEXT: Ranking = {
  rankDate: '2026-12-31', recordedAt: '2026-12-31T08:40:00Z',
  picks: [['113001', '甲转债', 101.235, 5, 106.235], ['123002', '乙转债', 102, 5, 107]],
}
export const FORWARD: Forward = {
  asOf: '2026-12-04', rankings: [OLD], missedRankings: [],
  holdings: OLD.picks.map(([code, name, rankClose]) => ({ code, name, rankClose, last: rankClose, ended: null })),
  prices: [['2026-12-04', { '127110': 131.649, '123091': 110.91 }]],
  periods: [{ rankDate: OLD.rankDate, execDate: '2026-12-01' }],
  summary: { through: '2026-12-04', strategy: { total: -.00906 }, hold: { total: -.01422 } },
}
export const ALERTS: Alerts = {
  schemaVersion: 1, asOf: '2026-12-07', generatedAt: '2026-12-07T08:40:00Z', checkedAt: '2026-12-07T08:40:00Z',
  source: [{ id: 'eastmoney-datacenter', url: 'https://datacenter-web.eastmoney.com/api/data', fetchedAt: '2026-12-07T08:40:00Z' }],
  coverage: { rankDate: OLD.rankDate, codes: ['127110', '123091', '113001', '123002'], failed: ['123002'] },
  calendar: { coverageThrough: '2027-12-31', upcoming: [{ rankDate: NEXT.rankDate, execDate: '2027-01-04' }] },
  bonds: {
    '127110': {
      name: '广核转债', status: 'alert', kind: 'redeem', noticeDate: '2026-12-02', recordDate: '2026-12-28',
      lastTradeDate: '2026-12-23', lastConvertDate: '2026-12-28', redeemPrice: 100.19, dateSource: 'override',
      officialUrl: 'https://static.cninfo.com.cn/finalpage/2026-12-02/1225700495.PDF', note: '赎回价含息含税',
    },
    '123091': {
      name: '长海转债', status: 'alert', kind: 'maturity', recordDate: '2026-12-22', lastTradeDate: '2026-12-17',
      lastConvertDate: '2026-12-22', redeemPrice: 111, dateSource: 'override',
      officialUrl: 'https://money.finance.sina.com.cn/corp/view/vCB_AllBulletinDetail.php?id=12715699&stockid=300196',
    },
    '113001': { name: '甲转债', status: 'clear' },
    '123002': { name: '乙转债', status: 'unknown' },
  },
}
export const BACKTEST: Backtest = {
  schemaVersion: 1, asOf: '2026-11-30', period: { from: '2018-01-31', to: '2026-11-30' },
  baseline: { annual: 12.40, maxDrawdown: -22.53 }, index: { annual: 4.78, maxDrawdown: -21.85 },
  scenarios: [{
    capital: 50000, method: 'B', fee: 'w1min1', annual: 10, maxDrawdown: -20,
    excessVsIndex: 5.22, gapVsBaseline: -2.4, avgCashShare: 20, worstYear: { year: 2024, ret: -10 },
  }],
  notes: ['5 万元整手的对照结果。'],
}

export function alertsEnvelope(data = ALERTS) {
  return {
    schemaVersion: data.schemaVersion, source: data.source, asOf: data.asOf, generatedAt: data.generatedAt,
    frequency: 'intraday', expectedLagDays: 2, calendar: 'cn', units: { 'bonds.*.redeemPrice': 'CNY（每张）' },
    currency: 'CNY', status: 'complete', data,
  }
}
