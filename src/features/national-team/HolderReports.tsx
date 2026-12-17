import React from 'react'

const sse = 'https://www.sse.com.cn/disclosure/fund/announcement/c/new/'
const cninfo = 'https://static.cninfo.com.cn/finalpage/'

// PDF 页码指向年报 §9.2 的实名持有人行、中报 §8.1 的持有人结构表。
// 联接基金是否已计入机构份额因产品而异，避免把结构占比直接作跨基金比较。
const reports = [
  { code: '510300', name: '华泰柏瑞沪深300', accounts: '511,881',
    annual: sse + '2026-03-31/510300_20260331_W6CZ.pdf#page=75', interim: sse + '2026-08-29/510300_20260829_2Q86.pdf#page=60' },
  { code: '510050', name: '华夏上证50', accounts: '226,246',
    annual: sse + '2026-03-31/510050_20260331_O8IB.pdf#page=53', interim: sse + '2026-08-31/510050_20260831_HP51.pdf#page=48' },
  { code: '159915', name: '易方达创业板', accounts: '278,180',
    annual: cninfo + '2026-03-31/1225057688.PDF#page=64', interim: cninfo + '2026-08-31/1225532088.PDF#page=47' },
  { code: '510500', name: '南方中证500', accounts: '193,399',
    annual: sse + '2026-03-31/510500_20260331_Q394.pdf#page=90', interim: sse + '2026-08-31/510500_20260831_5WK8.pdf#page=61' },
]

export default function HolderReports() {
  return <details className="nt-note">
    <summary>为什么有了新中报，仍看不到汇金持有多少份？</summary>
    <p>自 2026 年 5 月 1 日起施行的<a href="https://www.csrc.gov.cn/csrc/c101954/c7619929/content.shtml" target="_blank" rel="noreferrer">证监会定期报告准则第 31 条</a>要求披露持有人户数和持有人结构，未要求列出前十名持有人的姓名或名称。</p>
    <p>这四只 ETF 的 2025 年报列出了前十名持有人。2026 年中报列出了下面的户数和持有人结构，无法从机构合计份额推算汇金持仓。户数按各基金报告口径列示。</p>
    <ul>{reports.map(r => <li key={r.code}>
      {r.name}（{r.code}） · {r.accounts} 户 ·{' '}
      <a href={r.annual} aria-label={r.code + ' 2025 年报前十名持有人'} target="_blank" rel="noreferrer">2025 年报 §9.2</a> ·{' '}
      <a href={r.interim} aria-label={r.code + ' 2026 中报持有人结构'} target="_blank" rel="noreferrer">2026 中报 §8.1</a>
    </li>)}</ul>
  </details>
}
