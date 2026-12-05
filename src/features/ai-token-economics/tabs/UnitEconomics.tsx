import React, { useState } from 'react'
import { PairChart } from '../BarChart'
import {
  SENSITIVITY_DEFAULT, UNIT_EXAMPLE, changeOf, grossPerUnit, revenueAfter, sensitivity, volumeMultipleToKeepGross,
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
    <div className="ate-box" role="group" aria-labelledby="ate-sens">
      <h3 id="ate-sens">拖动看看：用量增长能不能盖过降价</h3>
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
      <button type="button" className="ate-reset" onClick={() => setInput(SENSITIVITY_DEFAULT)}>恢复默认假设</button>
    </div>
  )
}

/** 价格页签末节：降价对单位利润的杠杆（假设模型，与事实区分开） */
export default function UnitEconomics({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const before = UNIT_EXAMPLE.before, after = UNIT_EXAMPLE.after
  const keep = volumeMultipleToKeepGross(before, after)
  return (
    <section className="ate-section ate-section--model" aria-labelledby="ate-unit">
      <h2 id="ate-unit">利润杠杆：降价之后，用量要涨多少才能维持收入和毛利（假设模型）</h2>
      <p>这一节是示意模型，不是任何公司的数据。模型降价要看<b>售价降得比成本快还是慢</b>。假设每百万 Token 售价 10→5、成本 5→3：</p>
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
      <p>售价 {pct(changeOf(before.price, after.price), 0)}，成本 {pct(changeOf(before.cost, after.cost), 0)}，单位毛利润 {pct(changeOf(grossPerUnit(before), grossPerUnit(after)), 0)}。要维持<b>收入</b>不降，用量要达到原来的 {(before.price / after.price).toFixed(1)} 倍；要维持<b>毛利总额</b>不降，用量要达到原来的 <b>{keep} 倍</b>（即增长 {Math.round((keep - 1) * 100)}%）。毛利门槛更高，因为单位毛利降得比售价更多。若降价后单位毛利变成零或负数，用量再涨也补不回原来的毛利。</p>
      <Sensitivity />
      <div className="ate-callout">
        <h3>收入不降的条件</h3>
        <p>收入变化 =（1 + 用量增速）×（1 + 价格变化）− 1。价格降一半时：</p>
        <ul>
          <li>用量涨到 3 倍：收入 {pct(revenueAfter(-0.5, 3), 0)}；</li>
          <li>用量只涨 50%：收入 {pct(revenueAfter(-0.5, 1.5), 0)}。</li>
        </ul>
        <p>所以要同时看两条线：用量增速能否持续高于价格降幅（收入不降），单位成本降得是否比售价快（毛利不降）。Ramp 最新一期（{snapshot.weekEnding} 当周对比 4 周前）用量 {pct(snapshot.tokenUsage)}、估算花费 {pct(snapshot.tokenSpend)}：{snapshot.tokenSpend < 0 ? '用量的增长没能盖过单价下降，花费减少了。' : snapshot.tokenSpend < snapshot.tokenUsage / 2 ? '花费仍在增长，但明显慢于用量。' : '花费与用量一起增长。'}</p>
      </div>
    </section>
  )
}
