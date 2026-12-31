// 「什么情况说明我错了」的最近实际值。2026-12-24 按各公司最近一期披露整理，
// 与 docs/research/holdings-exit-rules-2026-12-24/README.md「最近实际值」逐条对应（测试核对日期和来源）。
// 条件原文在 ownerTheses.ts，这里只列事实和对照结果。下次财报后要重新整理；到期或有新财报时页面会标「待重新核对」。
// 判断口径：没达到条件写的数字 → clear；达到 → hit；条件判断不了 → unclear；公司不披露 → no-data。
import { OWNER_LINES } from './ownerPortfolio'

export const THESIS_CHECKS_AS_OF = '2026-12-24'

export type ThesisCheck = {
  code: string
  /** 对照的是哪一条 */
  item: string
  /** 最近实际值 */
  latest: string
  /** 披露日 */
  reported: string
  source: string
  verdict: 'clear' | 'hit' | 'unclear' | 'no-data'
  /** 2026-12-24（Cerebras 有三条是 12-28）才写成数字，从下次财报起正式算；第一次对过以后去掉 */
  isNew?: true
}

export const VERDICT_LABEL: Record<ThesisCheck['verdict'], string> = {
  clear: '没碰到', hit: '碰到', unclear: '说不清', 'no-data': '没有数据',
}

const SEC = 'https://www.sec.gov/Archives/edgar/data/'
const CBRS_CALL = 'https://ca.investing.com/news/stock-market-news/earnings-call-transcript-cerebras-tops-guidance-in-q3-2026-shares-jump-after-hours-93CH-4954668'

export const THESIS_CHECKS: readonly ThesisCheck[] = [
  { code: 'CBRS', item: '营收连续两个季度环比下滑', verdict: 'clear', reported: '2026-11-12', source: SEC + '0002021728/000162828026073366/cbrsannouncesfinancialresu.htm',
    latest: '二季度比上季少 6.9%，三季度比上季多 17.0%，没有连降两季。' },
  { code: 'CBRS', item: '前两大客户以外的收入连续两个季度低于去年同期', verdict: 'clear', isNew: true, reported: '2026-11-12', source: SEC + '0002021728/000162828026073494/cbrs-20260930.htm',
    latest: '按占比推算，二季度约 0.61 亿美元，三季度约 0.59 亿；去年同期约 0.12 亿和 0.22 亿。' },
  { code: 'CBRS', item: '公司把 OpenAI 机房赶上进度的时间推迟到 2027 年下半年以后', verdict: 'clear', isNew: true, reported: '2026-11-12', source: CBRS_CALL,
    latest: '现在就晚了。公司 11 月说缺的是土地、电力和厂房，预计 2027 年下半年赶上。' },
  { code: 'CBRS', item: '被取消的 OpenAI 容量累计超过合同的 5%', verdict: 'clear', isNew: true, reported: '2026-11-12', source: CBRS_CALL,
    latest: '合同共 750 兆瓦，5% 是 37.5 兆瓦。公司预计今年取消的不到 5%，没公布实际取消了多少。晚交 90 天以上，双方都能取消那一部分。' },
  { code: 'CBRS', item: '手里的钱照当季速度花撑不过四个季度', verdict: 'clear', isNew: true, reported: '2026-11-12', source: SEC + '0002021728/000162828026073494/cbrs-20260930.htm',
    latest: '能动用约 73.61 亿美元，三季度花掉约 8.39 亿，约够 8.8 个季度。花钱越来越快：一季度只花 1.20 亿，按那个速度够 18 个季度以上。' },
  { code: 'NTRA', item: '临床残留病检测量（Signatera 加 Latitude）增速连续两个季度低于 20%', verdict: 'clear', reported: '2026-11-05', source: SEC + '0001604821/000160482126000032/ntra-20260930xex992.htm',
    latest: '二、三季度都比去年同期多约 56%。公司只公布两种检测的合计。' },
  { code: 'NTRA', item: '主要适应症的医保报销被收紧', verdict: 'clear', reported: '2026-11-05', source: SEC + '0001604821/000160482126000032/ntra-20260930xex991.htm',
    latest: '公司公告里没有查到收紧，还新增了肝细胞癌的连续监测。只查了公司公告，没有逐项核对报销表。' },
  { code: 'TSM', item: '毛利率连续两个季度低于 65%', verdict: 'clear', isNew: true, reported: '2026-10-15', source: SEC + '0001046179/000104617926000726/a3q26e_withguidancexfinal.htm',
    latest: '二季度 67.7%，三季度 66.4%。公司预计四季度 65%–67%，离线很近。' },
  { code: 'TSM', item: '美元营收同比增速连续两个季度低于 20%', verdict: 'clear', isNew: true, reported: '2026-10-15', source: SEC + '0001046179/000104617926000726/a3q26e_withguidancexfinal.htm',
    latest: '二季度多 33.7%，三季度多 41.2%。各客户的订单和新厂单独的回报，公司不公布。' },
  { code: 'RKLB', item: '到 2027 年底 Neutron 还没有首飞', verdict: 'clear', isNew: true, reported: '2026-10-14', source: SEC + '0001819994/000181999426000067/rklb-20261014.htm',
    latest: '还没到期。原定 2026 年四季度首飞，公司现在说不早于 2027 年。12-23 完成推力模块地面联试，仍未首飞。' },
  { code: 'RKLB', item: '发射业务连续两个季度收入抵不上成本', verdict: 'clear', isNew: true, reported: '2026-11-09', source: SEC + '1819994/000181999426000074/rklb-20260930.htm',
    latest: '三季度收入 0.531 亿美元，成本 0.343 亿，毛利率约 35%，是今年最低（二季度约 43%）。数字在季报的分部表里。' },
  { code: 'AVGO', item: 'AI 半导体收入连续两个季度同比增速低于 20%', verdict: 'clear', reported: '2026-12-09', source: SEC + '0001730168/000173016826000089/avgo-11012026x8kxex99.htm',
    latest: '最近两季分别比去年同期多 221% 和 245%。' },
  { code: 'AVGO', item: '最大的定制芯片客户转向自研或别家', verdict: 'clear', reported: '2026-12-16', source: SEC + '0001730168/000173016826000094/avgo-20261101.htm',
    latest: '没有查到这类披露。一家分销客户占全年收入 49%，上年 32%，客户更集中了。' },
  { code: 'MRVL', item: '数据中心收入连续两个季度比上一季少，或同比增速连续两个季度低于 20%', verdict: 'clear', isNew: true, reported: '2026-12-01', source: SEC + '0001835632/000183563226000034/mrvl-20261031.htm',
    latest: '最近两季是 21.7 亿和 26.5 亿美元，分别比去年同期多 46% 和 75%，也都比上一季多。' },
  { code: 'MRVL', item: '公司把 2028 财年收入目标降到 200 亿美元以下', verdict: 'clear', isNew: true, reported: '2026-12-02', source: 'https://investor.marvell.com/sec-filings/all-sec-filings/content/0001104659-26-133817/0001104659-26-133817.pdf',
    latest: '10 月定的是 200 亿，12 月 1 日电话会提高到 220 亿以上。只算 Marvell 自己，不含收购 Lumentum。' },
  { code: 'MRVL', item: '最大直接客户的收入占比连续两个季度高于去年同期', verdict: 'clear', isNew: true, reported: '2026-12-01', source: 'https://investor.marvell.com/sec-filings/all-sec-filings/content/0001835632-26-000034/0001835632-26-000034.pdf',
    latest: '上季 16%，和去年一样；最近一季 22%，去年同期 11%。已经高了一季，再高一季就碰到。' },
  { code: 'AXP', item: '持卡人消费额同比增速连续两个季度低于 5%', verdict: 'clear', reported: '2026-10-23', source: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf',
    latest: '二季度多 9%，三季度多 8%（已扣除汇率影响）。' },
  { code: 'AXP', item: '核销率超过 2.5%', verdict: 'clear', reported: '2026-10-23', source: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf',
    latest: '二季度 2.0%，三季度 1.8%，去年三季度 1.9%。' },
  { code: 'GOOG', item: '搜索广告收入连续两个季度同比下滑', verdict: 'clear', reported: '2026-10-28', source: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf',
    latest: '三季度 633.50 亿美元，比去年同期多 12.0%。' },
  { code: 'GOOG', item: '谷歌云营收增速跌破 20%', verdict: 'clear', reported: '2026-10-28', source: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf',
    latest: '三季度比去年同期多 103%。' },
  { code: 'GOOG', item: '花完投资后剩下的现金连续两个季度是负数', verdict: 'hit', isNew: true, reported: '2026-10-28', source: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf',
    latest: '二季度差 58.55 亿，三季度差 90.65 亿美元，钱主要花在建机房。最近四季合计还剩 197.47 亿。' },
  { code: 'MSFT', item: 'Azure 收入同比增速连续两个季度低于 20%', verdict: 'clear', isNew: true, reported: '2026-10-28', source: 'https://www.microsoft.com/en-us/investor/earnings/fy-2027-q1/metrics',
    latest: '最近两季分别比去年同期多 42% 和 48%。' },
  { code: 'MSFT', item: '花完投资后剩下的现金连续两个季度是负数', verdict: 'clear', isNew: true, reported: '2026-10-28', source: 'https://www.microsoft.com/en-us/Investor/earnings/FY-2027-Q1/press-release-webcast',
    latest: '最近两季剩 196.39 亿和 186.33 亿美元，没有变负。但都比去年同期少（23%、27%），因为建机房花得更快。' },
  { code: 'MSFT', item: '毛利率连续两个季度低于 66%', verdict: 'clear', isNew: true, reported: '2026-10-28', source: 'https://www.microsoft.com/en-us/Investor/earnings/FY-2027-Q1/press-release-webcast',
    latest: '最近一季 67.8%，去年同期 69.0%。' },
]

/** 整理时已知的下次财报日（多为预计）。财报追踪没收录的公司靠它提醒到期 */
const NEXT_REPORT: Readonly<Record<string, string>> = {
  TSM: '2027-01-14', MSFT: '2027-01-27', AXP: '2027-01-29', GOOG: '2027-02-03',
  NTRA: '2027-02-25', RKLB: '2027-02-25', AVGO: '2027-03-03', MRVL: '2027-03-04', CBRS: '2027-03-18',
}

/** 整理之后又有财报：latestReported 是站内最近一次已披露日；没有收录时看预计财报日到了没有 */
export function needsRecheck(code: string, latestReported: string | null, today: string): boolean {
  return (latestReported !== null && latestReported > THESIS_CHECKS_AS_OF) || (code in NEXT_REPORT && today >= NEXT_REPORT[code])
}

export type ThesisConcern = {
  code: string; name: string
  /** hit：已生效的条件碰到；hit-new：新写的条件碰到，下次财报起算；unclear：判断不了；pending：新写的条件还没正式对过 */
  kind: 'hit' | 'hit-new' | 'unclear' | 'pending'
  item: string
  /** 下次财报日 */
  due: string | null
}

const RANK = { hit: 0, 'hit-new': 1, unclear: 2, pending: 3 } as const

/** 先不加仓的长线持仓，每家一条：碰到的在前，再是判断不了的，最后是刚写成数字、还没正式对过的 */
export function thesisConcerns(checks: readonly ThesisCheck[] = THESIS_CHECKS): ThesisConcern[] {
  return OWNER_LINES.flatMap(({ code, name }): ThesisConcern[] => {
    const own = checks.filter(c => c.code === code)
    const found = own.find(c => c.verdict === 'hit' && !c.isNew) ?? own.find(c => c.verdict === 'hit')
      ?? own.find(c => c.verdict === 'unclear') ?? own.find(c => c.isNew)
    if (!found) return []
    const kind = found.verdict === 'hit' ? (found.isNew ? 'hit-new' : 'hit') : found.verdict === 'unclear' ? 'unclear' : 'pending'
    return [{ code, name, kind, item: found.item, due: NEXT_REPORT[code] ?? null }]
  }).sort((a, b) => RANK[a.kind] - RANK[b.kind] || (a.due ?? '').localeCompare(b.due ?? ''))
}

/** 有新写的条件时，从哪天的财报起正式算 */
export const newRuleFrom = (code: string, checks: readonly ThesisCheck[] = THESIS_CHECKS): string | null =>
  checks.some(c => c.code === code && c.isNew) ? NEXT_REPORT[code] ?? null : null
