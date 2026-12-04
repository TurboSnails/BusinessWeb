import React from 'react'
import { impliedPriceChange, type Snapshot } from '../data'
import { capexGuideSum, capexSum, latestOf } from '../industry'
import { REVENUE } from '../series'
import { pctSigned, yi } from '../parts'

/** 用最新数据逐条核对「危险组合」的三个条件 */
export default function DangerCheck({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const oai = REVENUE.points.filter(p => p.company === 'OpenAI' && p.metric === '年化收入').sort((a, b) => a.date.localeCompare(b.date))
  const o1 = oai[oai.length - 1], o0 = oai[oai.length - 2]
  const antQ = REVENUE.points.filter(p => p.company === 'Anthropic' && p.metric === '季度收入').sort((a, b) => a.date.localeCompare(b.date)).slice(-3)
  const capNow = capexSum('2026-09-30'), capAgo = capexSum('2025-09-30')
  const guide = capexGuideSum()
  const antCommit = latestOf('Anthropic', '采购与租赁承诺'), oaiCommit = latestOf('OpenAI', '算力承诺')
  const cut = latestOf('Anthropic', '降价对季度收入的影响')
  const implied = impliedPriceChange(snapshot.tokenSpend, snapshot.tokenUsage)
  return (
    <div className="ate-table-wrap">
      <table>
        <caption className="ate-caption">逐条核对（截至 2026-12-05 的公开数据）</caption>
        <thead><tr><th>条件</th><th>现在的读数</th><th>判断</th></tr></thead>
        <tbody>
          <tr><th scope="row">1. 终端付费增长放缓</th>
            <td>OpenAI 年化收入 {o0.date.slice(0, 7)} 约 {yi(o0.valueB)}美元，{o1.date.slice(0, 7)} 仍约 {yi(o1.valueB)}（报道，OpenAI 有异议）；Anthropic 季度收入环比从 {antQ.length === 3 ? pctSigned(antQ[1].valueB / antQ[0].valueB - 1) : '—'} 降到 {antQ.length === 3 ? pctSigned(antQ[2].valueB / antQ[1].valueB - 1) : '—'}，仍在高速增长。</td>
            <td><span className="ate-tag ate-tag--warn">部分出现</span></td></tr>
          <tr><th scope="row">2. 降价快、收入跟不上用量</th>
            <td>Ramp 最新一期用量 {pctSigned(snapshot.tokenUsage, 1)}、支出 {pctSigned(snapshot.tokenSpend, 1)}，同口径单价 {pctSigned(implied, 1)}（{snapshot.weekEnding} 当周对比 4 周前）；Anthropic 降价使三季度收入少了约 {cut ? yi(-cut.value) : '6 亿'}美元；OpenAI 实付单价较 3 月高点跌逾六成。支出仍为正增长，但明显慢于用量。</td>
            <td><span className="ate-tag ate-tag--warn">已出现</span></td></tr>
          <tr><th scope="row">3. 算力投入仍然激进</th>
            <td>四大云 2026 年三季度资本开支 {capNow && yi(capNow)}美元，同比 {capNow && capAgo && pctSigned(capNow / capAgo - 1)}；2026 年指引合计约 {yi(guide)}，2027 年都说继续大幅增加。Anthropic 算力承诺约 {antCommit && yi(antCommit.value)}、OpenAI 约 {oaiCommit && yi(oaiCommit.value)}美元。</td>
            <td><span className="ate-tag ate-tag--warn">已出现</span></td></tr>
        </tbody>
      </table>
      <p>三个条件第一次同时出现，但第一条只在 OpenAI 一家明显：Anthropic、三大云、Snowflake、Databricks、Fireworks、Baseten 的收入仍在加速或高速增长。接下来最关键的读数：Oracle 2026 年 12 月中旬的季报（RPO 与 OCI 增速）、OpenAI 12 月的年化收入、微软与 Google 2027 年 1 月底的季报（Azure 增速与资本开支指引），以及 Anthropic 上市后的首份季报。</p>
    </div>
  )
}
