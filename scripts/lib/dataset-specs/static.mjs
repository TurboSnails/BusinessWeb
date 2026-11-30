// 冻结研究快照的外壳规则（见 index.mjs）：手工整理或一次性脚本生成、之后不再更新的文件，frequency static，巡检不判过期。
// - *-2026-10-13.json：ETF 研究快照（宽基 / 行业 / 510300），2026-10-13 一次性整理，页面不再读取，留档；
// - etf-hs300-timing / etf-watch-pool / etf-macd-good：从朋友实验页手工同步的名单（docs/friend-lab-pages.md），没有生产脚本；
// - cn-review-snapshot-*、sp500-review-snapshot-*：研究复核时的报价快照（后者由 scripts/refresh-sp500-membership.mjs 按日期新建）。
// 原文件里的字符串 source（来源说明）与外壳 source 同名，改名为 sourceNote（没有读取方读这个字段）。
import { src, staticSpec } from './common.mjs'

const ETF_RESEARCH = staticSpec({ source: [src('etf-research-2026-10-13', 'docs/research', null)] })
const FRIEND_LAB = staticSpec({ source: [src('friend-lab-manual-sync', 'docs/friend-lab-pages.md', null)] })

/** 报价快照：来源说明是一段文字，外壳 source 按文字里的供应商列出，取数时间为 retrievalDate */
const quoteSnapshot = (ids, currency = null) => staticSpec({
  currency,
  rename: { source: 'sourceNote' },
  source: body => ids.map(([id, url]) => src(id, url, body?.retrievalDate ?? null)),
})

export const exact = {
  '510300-csi300-etf-analysis-2026-10-13.json': ETF_RESEARCH,
  'broad-etf-additions-2026-10-13.json': ETF_RESEARCH,
  'broad-etf-reports-2026-10-13.json': ETF_RESEARCH,
  'broad-etf-selection-2026-10-13.json': ETF_RESEARCH,
  'industry-etf-analysis-2026-10-13.json': ETF_RESEARCH,
  'industry-etf-trends-2026-10-13.json': ETF_RESEARCH,
  'etf-hs300-timing.json': FRIEND_LAB,
  'etf-watch-pool.json': FRIEND_LAB,
  'etf-macd-good.json': FRIEND_LAB,
  'cn-review-snapshot-2026-09-30.json': quoteSnapshot([['tencent-qt', 'https://qt.gtimg.cn']], 'CNY'),
}

export const patterns = [
  // 新建的报价快照来源随当次运行（Yahoo 直连或站内行情快照），统一记为 yahoo-finance + 站内快照；原文写在 sourceNote
  [/^sp500-review-snapshot-\d{4}-\d{2}-\d{2}\.json$/, quoteSnapshot([['yahoo-finance', 'https://finance.yahoo.com'], ['company-market-snapshot', 'src/data/companyMarketSnapshot.json']], 'USD')],
]
