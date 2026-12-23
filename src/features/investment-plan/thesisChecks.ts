// 「什么情况说明我错了」的最近实际值。2026-12-22 按各公司最近一期披露整理，
// 与 docs/research/holdings-refresh-2026-12-22/tables.md「证伪条件的最新实际值」逐条对应（测试核对日期和来源）。
// 条件原文在 ownerTheses.ts，这里只列事实和对照结果。下次财报后要重新整理；到期或有新财报时页面会标「待重新核对」。
// 判断口径：条件写了数字、没达到 → clear；条件没写跟哪一期比、或没写数字，判断不了 → unclear；公司不披露 → no-data。
import { OWNER_LINES } from './ownerPortfolio'

export const THESIS_CHECKS_AS_OF = '2026-12-22'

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
}

export const VERDICT_LABEL: Record<ThesisCheck['verdict'], string> = {
  clear: '没碰到', hit: '碰到', unclear: '说不清', 'no-data': '没有数据',
}

const SEC = 'https://www.sec.gov/Archives/edgar/data/'

export const THESIS_CHECKS: readonly ThesisCheck[] = [
  { code: 'CBRS', item: '营收连续两个季度环比下滑', verdict: 'clear', reported: '2026-11-12', source: SEC + '0002021728/000162828026073366/cbrsannouncesfinancialresu.htm',
    latest: '二季度比上季少 6.9%，三季度比上季多 17.0%，没有连降两季。' },
  { code: 'CBRS', item: '最大客户的收入占比不降', verdict: 'unclear', reported: '2026-11-12', source: SEC + '0002021728/000162828026073494/cbrs-20260930.htm',
    latest: '三季度 38%。比上季的 34% 高，比去年同期的 70% 低。条件没写跟哪一期比。' },
  { code: 'CBRS', item: '现金消耗快过融资', verdict: 'unclear', reported: '2026-11-12', source: SEC + '0002021728/000162828026073494/cbrs-20260930.htm',
    latest: '只看三季度，花掉约 8.39 亿美元，融来约 0.16 亿，花得快。看前三季，花掉约 14.35 亿，融来 78.69 亿（含上市），融得多。' },
  { code: 'NTRA', item: 'Signatera 检测量增速连续两个季度低于 20%', verdict: 'clear', reported: '2026-11-05', source: SEC + '0001604821/000160482126000032/ntra-20260930xex992.htm',
    latest: '二、三季度的检测量都比去年同期多约 56%。这是公司两种同类检测的合计，Signatera 单独的数没查到。' },
  { code: 'NTRA', item: '主要适应症的医保报销被收紧', verdict: 'clear', reported: '2026-11-05', source: SEC + '0001604821/000160482126000032/ntra-20260930xex991.htm',
    latest: '没有查到收紧。公司称美国老人医保新增覆盖肝细胞癌的连续监测。' },
  { code: 'TSM', item: '季度毛利率', verdict: 'unclear', reported: '2026-10-15', source: SEC + '0001046179/000104617926000726/a3q26e_withguidancexfinal.htm',
    latest: '三季度 66.4%，上季 67.7%，去年同期 59.5%。公司预计四季度 65%–67%。条件没写低于多少算错。' },
  { code: 'TSM', item: '客户订单、扩产进度和新增产能的回报', verdict: 'unclear', reported: '2026-12-10', source: SEC + '0001046179/000104617926000870/tsm-revenue20261210.htm',
    latest: '11 月营收比去年同期多 63.5%。前三季扩产花了 406.4 亿美元。各客户订单和新增产能的回报没查到，条件也没写数字。' },
  { code: 'RKLB', item: 'Neutron 首飞或复用再推迟一年以上', verdict: 'unclear', reported: '2026-10-14', source: SEC + '0001819994/000181999426000067/rklb-20261014.htm',
    latest: '公司说首飞不早于 2027 年，没给具体日期，算不出推迟了多久。' },
  { code: 'RKLB', item: '发射业务毛利率转负', verdict: 'no-data', reported: '2026-11-09', source: SEC + '0001819994/000181999426000073/rklb-11092026ex991.htm',
    latest: '公司不单独公布发射业务。全公司三季度毛利率 33.6%。' },
  { code: 'AVGO', item: 'AI 半导体收入连续两个季度同比增速低于 20%', verdict: 'clear', reported: '2026-12-09', source: SEC + '0001730168/000173016826000089/avgo-11012026x8kxex99.htm',
    latest: '最近两季分别比去年同期多 221% 和 245%。' },
  { code: 'AVGO', item: '最大的定制芯片客户转向自研或别家', verdict: 'clear', reported: '2026-12-16', source: SEC + '0001730168/000173016826000094/avgo-20261101.htm',
    latest: '没有查到这类披露。一家分销客户占全年收入 49%，上年 32%，客户更集中了。' },
  { code: 'MRVL', item: '项目量产节奏', verdict: 'unclear', reported: '2026-12-01', source: 'https://investor.marvell.com/news-events/press-releases',
    latest: '管理层说新的大客户项目下一财年量产（转述）。具体项目和日期没查到，条件也没写数字。' },
  { code: 'MRVL', item: '数据中心收入与客户集中度', verdict: 'unclear', reported: '2026-12-01', source: SEC + '0001835632/000183563226000034/mrvl-20261031.htm',
    latest: '数据中心收入 26.504 亿美元，比去年同期多 75%。单一客户占比没查到，条件没写多少算错。' },
  { code: 'AXP', item: '持卡人消费额同比增速连续两个季度低于 5%', verdict: 'clear', reported: '2026-10-23', source: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf',
    latest: '二季度多 9%，三季度多 8%（已扣除汇率影响）。' },
  { code: 'AXP', item: '核销率明显上升', verdict: 'clear', reported: '2026-10-23', source: 'https://s26.q4cdn.com/747928648/files/doc_earnings/2026/q3/presentation/Q3-2026-Earnings-Presentation.pdf',
    latest: '三季度 1.8%，去年同期 1.9%。' },
  { code: 'GOOG', item: '搜索广告收入连续两个季度同比下滑', verdict: 'clear', reported: '2026-10-28', source: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf',
    latest: '三季度 633.50 亿美元，比去年同期多 12.0%。' },
  { code: 'GOOG', item: '谷歌云营收增速跌破 20%', verdict: 'clear', reported: '2026-10-28', source: 'https://s206.q4cdn.com/479360582/files/doc_financials/2026/q3/2026q3-alphabet-earnings-release.pdf',
    latest: '三季度比去年同期多 103%。' },
  { code: 'MSFT', item: 'Azure 增长、资本开支和自由现金流是否同步改善', verdict: 'unclear', reported: '2026-10-28', source: 'https://www.microsoft.com/en-us/Investor/earnings/FY-2027-Q1/press-release-webcast',
    latest: '没有同步：Azure 多 48%，自由现金流少 27%（186.33 亿美元，去年同期 256.63 亿）。条件没写差多少算错。' },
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

/** 每家一句外行能懂的话；没写到的公司用条件名拼 */
const CONCERN: Readonly<Record<string, string>> = {
  CBRS: '最大客户占收入 38%，比上季高、比去年低，算不算出错说不清，先不加仓',
  RKLB: '新火箭首飞还没有日期，推迟了多久说不清，先不加仓',
  MSFT: '云业务在涨，但花完投资后剩下的现金比去年少 27%，算不算出错说不清，先不加仓',
  TSM: '认错条件没写数字，判断不了有没有出错，先不加仓',
  MRVL: '认错条件没写数字，判断不了有没有出错；收购 Lumentum 还在等美国反垄断审查，先不加仓',
}

/** 碰到或说不清的持仓，每家一条，碰到的在前 */
export function thesisConcerns(checks: readonly ThesisCheck[] = THESIS_CHECKS): { code: string; name: string; text: string }[] {
  return OWNER_LINES.flatMap(({ code, name }) => {
    const own = checks.filter(c => c.code === code)
    const hit = own.find(c => c.verdict === 'hit')
    if (hit) return [{ code, name, text: `已经碰到认错条件「${hit.item}」，先不加仓`, rank: 0 }]
    const unclear = own.find(c => c.verdict === 'unclear')
    return unclear ? [{ code, name, text: CONCERN[code] ?? `「${unclear.item}」说不清有没有碰到，先不加仓`, rank: 1 }] : []
  }).sort((a, b) => a.rank - b.rank).map(({ code, name, text }) => ({ code, name, text }))
}
