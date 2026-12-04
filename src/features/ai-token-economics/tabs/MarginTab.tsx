import React, { useState } from 'react'
import DangerCheck from './DangerCheck'
import { Link } from 'react-router-dom'
import { PairChart } from '../BarChart'
import {
  RAMP_LIMITS, SENSITIVITY_DEFAULT, UNIT_EXAMPLE, WATCHLIST,
  buildClaims, changeOf, grossPerUnit, revenueAfter, sensitivity, volumeMultipleToKeepGross,
  type SensitivityInput, type Snapshot,
} from '../data'

const pct = (v: number, digits = 1) => Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(digits)}%` : '—'
const num = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 1 })

const SLIDERS: Array<{ key: 'tokenGrowth' | 'priceChange' | 'unitCostChange'; label: string; min: number; max: number }> = [
  { key: 'tokenGrowth', label: 'Token 使用量增长', min: -50, max: 200 },
  { key: 'priceChange', label: 'API 平均售价变化', min: -80, max: 50 },
  { key: 'unitCostChange', label: '单位推理成本变化', min: -80, max: 50 },
]

function Sensitivity(): JSX.Element {
  const [input, setInput] = useState<SensitivityInput>(SENSITIVITY_DEFAULT)
  const r = sensitivity(input)
  const base = input.revenue - input.cost
  return (
    <section className="ate-box" aria-labelledby="ate-sens">
      <h3 id="ate-sens">用量增长能不能盖过降价？</h3>
      <p className="ate-note">纯假设模型：初始收入 100、推理成本 50。不含训练、研发、销售费用与资本开支，不代表任何公司的实际毛利率。</p>
      <div className="ate-sliders">
        {SLIDERS.map(s => (
          <label key={s.key}>
            <span>{s.label}<b>{pct(input[s.key], 0)}</b></span>
            <input type="range" min={s.min} max={s.max} step={1} value={Math.round(input[s.key] * 100)}
              onChange={e => setInput({ ...input, [s.key]: Number(e.target.value) / 100 })} />
          </label>
        ))}
      </div>
      <dl className="ate-result">
        <div><dt>收入</dt><dd>{num(r.revenue)}<small>{pct(r.revenueChange)}</small></dd></div>
        <div><dt>推理成本</dt><dd>{num(r.cost)}<small>{pct(r.cost / input.cost - 1)}</small></dd></div>
        <div><dt>毛利润</dt><dd>{num(r.gross)}<small>较初始 {num(base)}：{pct(r.grossChange)}</small></dd></div>
      </dl>
      <button type="button" className="ate-reset" onClick={() => setInput(SENSITIVITY_DEFAULT)}>恢复对话中的情形</button>
    </section>
  )
}


/** 利润与跟踪页签：单位毛利杠杆、敏感性、结论核对、投资含义 */
export default function MarginTab({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const before = UNIT_EXAMPLE.before, after = UNIT_EXAMPLE.after
  const claims = buildClaims(snapshot)
  return (
    <>
    <section className="ate-section" aria-labelledby="ate-margin">
      <h2 id="ate-margin">三、降价对单位利润的杠杆</h2>
      <p>模型降价要看<b>售价降得比成本快还是慢</b>。假设每百万 Token 售价 10→5、成本 5→3：</p>
      <PairChart
        title="单位毛利润（假设案例）"
        unit=" · 美元 / 百万 Token"
        format={v => `$${v}`}
        groups={[
          { label: '售价', before: before.price, after: after.price },
          { label: '成本', before: before.cost, after: after.cost },
          { label: '毛利润', before: grossPerUnit(before), after: grossPerUnit(after) },
        ]}
        legend={['降价前', '降价后']}
      />
      <p>售价 {pct(changeOf(before.price, after.price), 0)}，成本 {pct(changeOf(before.cost, after.cost), 0)}，单位毛利润 {pct(changeOf(grossPerUnit(before), grossPerUnit(after)), 0)}。要维持毛利总额，销量要达到原来的 <b>{volumeMultipleToKeepGross(before, after)} 倍</b>（即增长 150%）。</p>
      <Sensitivity />
      <div className="ate-callout">
        <h3>杰文斯悖论不是必然规律</h3>
        <ul>
          <li>Token 价格 −50%、需求 3 倍：收入 {pct(revenueAfter(-0.5, 3), 0)}；</li>
          <li>Token 价格 −50%、需求只增 50%：收入 {pct(revenueAfter(-0.5, 1.5), 0)}。</li>
        </ul>
        <p>决定估值的是需求弹性能否持续超过价格下降速度。</p>
      </div>
    </section>

    <section className="ate-section" aria-labelledby="ate-claims">
      <h2 id="ate-claims">六、哪些结论站得住</h2>
      <div className="ate-table-wrap">
        <table>
          <thead><tr><th>说法</th><th>判断</th><th>依据</th><th>状态</th></tr></thead>
          <tbody>{claims.map(c => <tr key={c.claim}><th scope="row">{c.claim}</th><td>{c.verdict}</td><td>{c.basis}</td><td><span className="ate-tag">{c.status}</span></td></tr>)}</tbody>
        </table>
      </div>
      <h3>Ramp 数据的局限</h3>
      <dl className="ate-limits">{RAMP_LIMITS.map(l => <React.Fragment key={l.title}><dt>{l.title}</dt><dd>{l.detail}</dd></React.Fragment>)}</dl>
      <p>适合观察美国企业 AI 采用率与支出趋势，是领先指标；不适合判断 OpenAI、Anthropic 是否盈利，也不能单独判断算力是否供过于求。</p>
    </section>

    <section className="ate-section" aria-labelledby="ate-invest">
      <h2 id="ate-invest">七、对投资的含义与跟踪清单</h2>
      <p>价格战意味着 AI 创造的经济价值未必全部落在模型公司和算力供应商手里；长期受益者可能向能用廉价智能创造真实收入的应用公司转移。这一段是对话中的判断，不是已验证的事实。</p>
      <div className="ate-table-wrap">
        <table>
          <thead><tr><th>指标</th><th>健康信号</th><th>风险信号</th></tr></thead>
          <tbody>{WATCHLIST.map(w => <tr key={w.metric}><th scope="row">{w.metric}</th><td>{w.healthy}</td><td>{w.risk}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="ate-callout">
        <h3>真正危险的组合（三者同时出现）</h3>
        <ol>
          <li>头部 AI 应用的终端付费增长放缓；</li>
          <li>模型价格持续下降，API 收入增长跟不上 Token 用量；</li>
          <li>OpenAI、Anthropic 仍按激进速度扩大算力资本开支。</li>
        </ol>
        <p>若出现“Token 用量保持 50% 以上增长，客户实际支付只增长个位数甚至转负”，同时大型云厂商资本开支仍快速增长，算力需求与经济回报就开始脱节，压力会沿产业链传到云服务商、GPU 厂商和数据中心建设商。</p>
      </div>
        <DangerCheck snapshot={snapshot} />
      <p className="ate-links">相关：<Link to="/industry-landscape">产业格局</Link> · <Link to="/future-trends">主题研究</Link> · <Link to="/research-notes">公司研究</Link></p>
    </section>
    </>
  )
}
