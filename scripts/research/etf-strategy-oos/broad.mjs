// 作者「我用的规则」第④条（2026-12-07 作者：「我的策略里面加一个 A 股 ETF『择时 + 只认金叉』」）：
// 4 只宽基 ETF 按可执行口径（沪深 300ETF ÷ 红利 ETF 高于 20 日线为牛；牛市 MACD 金叉次日开盘买，熊市不开新仓；死叉次日开盘卖）的当前状态。
// 由 shadow.mjs 在取完基准后调用，日线取法（腾讯 / 东财、按分红比例复权）与影子运行完全相同；
// 不进冻结名单（universe.json）、不写存档快照，只写 public/data/etf-timing-broad.json，每次覆盖。历史统计，不构成投资建议。
import { timingGold } from './strategies.mjs'
import { writeDatasetFile } from '../../lib/dataset-specs.mjs'

export const BROAD_OUT = 'public/data/etf-timing-broad.json'
export const BROAD_ETFS = [
  { code: '510300', name: '沪深300ETF华泰柏瑞', index: '沪深 300' },
  { code: '510500', name: '中证500ETF南方', index: '中证 500' },
  { code: '512100', name: '中证1000ETF南方', index: '中证 1000' },
  { code: '159915', name: '创业板ETF易方达', index: '创业板指' },
]

/** 单只的状态：持有 / 空仓、明天要做的（pending）、最近一次信号 */
export function broadItem(etf, bars, bull) {
  const r = timingGold(bars, bull)
  const last = bars.at(-1)
  return { ...etf, close: last.close, date: last.date, holding: r.pos.at(-1) === 1, pending: r.pending ?? null, lastSignal: r.lastSignal ?? null }
}

/**
 * have：已取到的日线（code → bars，基准 510300 / 159915 直接复用）；fetchBars(code) 取其余的。
 * 单只失败记进 missing，不中断；全部失败不写文件。
 */
export async function writeBroad({ asOf, bull, hsBull, have, fetchBars }) {
  const items = [], missing = []
  for (const etf of BROAD_ETFS) {
    try {
      const bars = have.get(etf.code) ?? await fetchBars(etf.code)
      items.push(broadItem(etf, bars, bull))
    } catch (e) { missing.push({ code: etf.code, error: String(e.message).slice(0, 160) }) }
  }
  if (!items.length) return { wrote: false, missing }
  const generatedAt = new Date().toISOString()
  writeDatasetFile(BROAD_OUT, {
    asOf, generatedAt, hs300Bull: hsBull,
    rule: '沪深 300ETF ÷ 红利 ETF 高于 20 日均线为牛；牛市 MACD(12/26/9) 金叉次日开盘买，熊市不开新仓；死叉次日开盘卖。与冻结影子实验取数相同，卖出推迟到次日开盘。',
    sources: [{ id: 'etf-strategy-oos', url: 'scripts/research/etf-strategy-oos/broad.mjs' }],
    items, missing,
  })
  return { wrote: true, n: items.length, missing }
}
