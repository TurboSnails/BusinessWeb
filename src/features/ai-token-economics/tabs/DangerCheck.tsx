import React from 'react'
import { impliedPriceChange, type Snapshot } from '../data'
import { capexGuideSum, capexSum, latestOf } from '../industry'
import { REVENUE } from '../series'
import { pctSigned, yi } from '../parts'
import { TabLink } from '../nav'
import PlainFold from '../../../components/PlainFold'
import { TableWrap } from '../../../components/ui'

export type CheckStatus = '已出现' | '部分出现' | '未出现' | '数据不足'
export interface RiskRow { cond: string; threshold: string; reading: React.ReactNode; status: CheckStatus; caveat: string }

/** 条件 2：用量增长被单价下降吃掉。花费转负 = 已出现；花费增速不到用量一半 = 部分出现 */
export function spendStatus(usage: number, spend: number): CheckStatus {
  if (usage <= 0) return '未出现'
  if (spend < 0) return '已出现'
  return spend < usage / 2 ? '部分出现' : '未出现'
}

/** 条件 1（代理）：OpenAI 最近两次年化收入相差不到 3% 视为停滞 */
export function stallStatus(prev: number, now: number): CheckStatus {
  return now / prev - 1 < 0.03 ? '部分出现' : '未出现'
}

/** 条件 3（代理）：四大云资本开支同比超过 30% 视为仍然激进 */
export function capexStatus(growth: number | undefined): CheckStatus {
  if (growth === undefined) return '数据不足'
  return growth > 0.3 ? '已出现' : growth > 0 ? '部分出现' : '未出现'
}

const TONE: Record<CheckStatus, string> = { 已出现: 'warn', 部分出现: 'warn', 未出现: 'flat', 数据不足: 'flat' }

/** 危险组合三条件：由最新数据判定状态，并写明每条用的是什么代理指标 */
export default function DangerCheck({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const oai = REVENUE.points.filter(p => p.company === 'OpenAI' && p.metric === '年化收入').sort((a, b) => a.date.localeCompare(b.date))
  const o1 = oai[oai.length - 1], o0 = oai[oai.length - 2]
  const antQ = REVENUE.points.filter(p => p.company === 'Anthropic' && p.metric === '季度收入').sort((a, b) => a.date.localeCompare(b.date)).slice(-3)
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const capG = capNow && capAgo ? capNow / capAgo - 1 : undefined
  const antCommit = latestOf('Anthropic', '采购与租赁承诺'), oaiCommit = latestOf('OpenAI', '算力承诺')
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  const rows: RiskRow[] = [
    {
      cond: '1. 终端付费增长放缓', threshold: '头部 AI 应用的付费收入增速明显回落',
      reading: <>头部应用的终端付费没有公开的连续数据，暂用 OpenAI 年化收入代替：{o0.date.slice(0, 7)} 约 {yi(o0.valueB)}美元，{o1.date.slice(0, 7)} 约 {yi(o1.valueB)}（报道，OpenAI 有异议）。Anthropic 季度收入环比从 {antQ.length === 3 ? pctSigned(antQ[1].valueB / antQ[0].valueB - 1) : '—'} 降到 {antQ.length === 3 ? pctSigned(antQ[2].valueB / antQ[1].valueB - 1) : '—'}，仍在高速增长。</>,
      status: stallStatus(o0.valueB, o1.valueB), caveat: '代理指标，只覆盖一家公司',
    },
    {
      cond: '2. 降价吃掉用量增长', threshold: '用量仍增长，花费增速不到用量一半或转负',
      reading: <>Ramp 最新一期（{snapshot.weekEnding} 当周对比 4 周前）用量 {pctSigned(snapshot.tokenUsage, 1)}、估算花费 {pctSigned(snapshot.tokenSpend, 1)}，同口径单价 {pctSigned(implied, 1)}；Anthropic 招股书称降价使三季度收入少了约 6 亿美元。</>,
      status: spendStatus(snapshot.tokenUsage, snapshot.tokenSpend), caveat: 'Ramp 企业样本，花费按标价估算；单期波动大，各期走势见「价格与成本」',
    },
    {
      cond: '3. 算力投入仍然激进', threshold: '资本开支增速高于 30%，且没有下调计划',
      reading: <>四大云 2026 年三季度资本开支 {capNow && yi(capNow)}美元，同比 {pctSigned(capG)}；2026 年指引合计约 {yi(capexGuideSum())}，2027 年都说继续大幅增加。Anthropic 算力承诺约 {antCommit && yi(antCommit.value)}、OpenAI 约 {oaiCommit && yi(oaiCommit.value)}美元。</>,
      status: capexStatus(capG), caveat: '用云厂商资本开支代替实验室投入；承诺金额不是年度支出',
    },
  ]
  const hit = rows.filter(r => r.status === '已出现').length, part = rows.filter(r => r.status === '部分出现').length
  return (
    <PlainFold id="ate-risk" className="ate-section" title="危险组合核对：三个条件现在怎样" plain={`三个条件里，${hit} 个已经出现，${part} 个部分出现。`}>
      <p>需求与回报脱节，通常表现为三件事同时发生：终端付费放缓、降价吃掉用量增长、算力投入仍然激进。下表按最新数据逐条判定。</p>
      <TableWrap label="危险组合核对" className="ate-table-wrap">
        <table className="ate-risk-table">
          <thead><tr><th>条件</th><th>判定标准</th><th>现在的读数</th><th>状态</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.cond}>
              <th scope="row">{r.cond}</th>
              <td>{r.threshold}</td>
              <td>{r.reading}<small className="ate-cell-note">{r.caveat}</small></td>
              <td><span className={`ate-dir ate-dir--${TONE[r.status]}`}>{r.status}</span></td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p>{hit === 3 ? '三个条件都已出现。' : `目前 ${hit} 条已出现、${part} 条部分出现。`}第一条只能用 OpenAI 一家的年化收入做代理，Anthropic、三大云、Snowflake、Databricks、Fireworks 的收入仍在高速增长，所以还不能说整条产业链已经脱节。甲骨文 12 月 14 日的季报已经出了：手里的订单从 6,640 亿美元降到 6,380 亿，云机房收入仍多 146%。接下来要看：下一期企业用 AI 的花费、OpenAI 12 月的年化收入、微软与谷歌 2027 年 1 月底的季报，以及 Anthropic 上市后的首份季报。实验室的承诺与利润见 <TabLink tab="labs" section="ate-labs-growth">前沿实验室</TabLink>。</p>
    </PlainFold>
  )
}
