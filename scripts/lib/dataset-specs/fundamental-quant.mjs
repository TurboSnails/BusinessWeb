import { maxIsoDate, src, staticSpec } from './common.mjs'

const prices = src('cn-point-in-time-prices', 'docs/research/factorlab/DATA-CN-HK.md')
const reports = src('cn-point-in-time-financials', 'docs/research/factorlab/DATA-CN-HK.md')
const ledger = src('cn-research-ledger', 'research-py/factor-ledger/cn.jsonl')
const official = src('cn-preregistered-forward', 'docs/research/factorlab-confirm-2026Q4/forward.json')
const monthly = { shape: 'inline', schemaVersion: 1, frequency: 'monthly', calendar: 'cn', expectedLagDays: 45, currency: 'CNY', indent: 0 }

export const exact = {
  'fundamental-quant/screen-cn.json': {
    ...monthly,
    units: { 'rows.mcap': '亿元', 'rows.mcapFloat': '亿元', 'rows.amt20': '亿元', 'rows.pct.*': '百分位',
      'rows.scores.*': '百分位' },
    derive: body => ({ asOf: body.asof, source: [prices, reports], status: body.asofNote ? 'partial' : 'complete' }),
  },
  'fundamental-quant/evidence-cn.json': staticSpec({
    asOf: body => maxIsoDate(body.items.map(item => item.explore.lastPeriodEnd)),
    source: [ledger],
    units: { 'items[].series.topCap': 'ratio', 'items[].series.univCap': 'ratio',
      'items[].series.topEw': 'ratio', 'items[].series.univEw': 'ratio', 'items[].series.tmbEw': 'ratio' },
    currency: 'CNY',
    indent: 0,
  }),
  'fundamental-quant/forward-cn.json': {
    ...monthly,
    units: { 'snapshots[].holdings.*.wCap': 'ratio', 'snapshots[].realized.byPreset.*.*': 'ratio',
      'snapshots[].realized.univCap': 'ratio', 'snapshots[].realized.univEw': 'ratio', 'official[].months[].value': 'ratio' },
    derive: body => ({ asOf: maxIsoDate(body.snapshots.map(s => s.asof)), source: [prices, official], status: 'complete' }),
  },
}

export const patterns = []
