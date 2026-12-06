import React from 'react'
import { Link } from 'react-router-dom'
import { RAMP_LIMITS, buildClaims, type Snapshot } from './data'
import { INDUSTRY_META } from './industry'
import { TableWrap } from '../../components/ui'

/** 页底常驻（所有页签共用）：数据与方法、口径、结论核对。默认折叠 */
export default function MethodNotes({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const claims = buildClaims(snapshot)
  return (
    <section className="ate-method" aria-labelledby="ate-method-title">
      <h2 id="ate-method-title" className="ate-method__title">数据与方法</h2>
      <details>
        <summary>数据来源与更新记录</summary>
        <p>最初整理自 2026-10-25 的一份研究笔记，2026-11-28 按最新数据刷新，2026-12-01 补充时间序列，{INDUSTRY_META.retrievedAt} 加入推理平台、数据平台、AI 云与前沿实验室的公开数据，并按两轮独立评审修正口径。</p>
        <ul>
          <li>Ramp 的数字（用量、花费、单价、份额）由脚本直接解析自 Ramp AI Index 页面，每周一、四自动更新。</li>
          <li>公司数字来自财报、新闻稿、招股书（经媒体报道）与主要媒体，每条附出处；未上市公司的年化收入多为融资公告或媒体援引知情人士，标明来源类型。部分电话会引文来自第三方转写。</li>
          <li>标「第三方估算」的（Baseten 美元收入、GPU 租价指数）不是公司披露；标「待核」的没有找到原始来源；标「可复算」的由页面内公式推出。</li>
          <li>维护方法见仓库 <code>docs/ai-token-economics.md</code>。研究参考，不构成买卖建议。</li>
        </ul>
      </details>
      <details>
        <summary>常见口径陷阱</summary>
        <ul>
          <li><b>年化收入 ≠ 会计收入</b>：把近一个月或 28 天外推一年；「超过 X」按 X 记，是下限。</li>
          <li><b>总额与净额</b>：Anthropic 按总额确认经 AWS、Google 云市场的销售，OpenAI 只确认分到的净额，直接比较会高估 Anthropic。</li>
          <li><b>Ramp 花费是估算</b>：按 API 标价折算，不一定是实际账单；单价下降包含客户换用便宜型号。</li>
          <li><b>Token 不可跨平台比份额</b>：各家 Token 的定义（是否含输入、缓存、推理中间步骤）不同，免费、包月、按量、自带密钥、内部调用都混在里面，不能直接推成收入。</li>
          <li><b>云分部 ≠ 纯 AI</b>：AWS、Azure、Google Cloud 的增速是整个云分部，AI 是主要增量但不是全部；积压订单 / RPO 各家定义和期限不同，不宜相加。</li>
        </ul>
      </details>
      <details>
        <summary>Ramp 数据的局限</summary>
        <dl className="ate-limits">{RAMP_LIMITS.map(l => <React.Fragment key={l.title}><dt>{l.title}</dt><dd>{l.detail}</dd></React.Fragment>)}</dl>
        <p>适合观察美国企业 AI 采用率与支出趋势；不适合判断 OpenAI、Anthropic 是否盈利，也不能单独判断算力是否供过于求。</p>
      </details>
      <details>
        <summary>哪些说法站得住（{claims.length} 条）</summary>
        <TableWrap label="说法核实汇总" className="ate-table-wrap">
          <table>
            <thead><tr><th>说法</th><th>判断</th><th>依据</th><th>状态</th></tr></thead>
            <tbody>{claims.map(c => <tr key={c.claim}><th scope="row">{c.claim}</th><td>{c.verdict}</td><td>{c.basis}</td><td><span className="ate-tag">{c.status}</span></td></tr>)}</tbody>
          </table>
        </TableWrap>
      </details>
      <p className="ate-links">相关：<Link to="/industry-landscape">产业格局</Link> · <Link to="/future-trends">主题研究</Link> · <Link to="/research-notes">公司研究</Link></p>
    </section>
  )
}
