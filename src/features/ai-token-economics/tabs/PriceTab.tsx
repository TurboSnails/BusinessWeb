import React from 'react'
import { RefreshCw } from 'lucide-react'
import BarChart from '../BarChart'
import { PRICE_EVENTS, impliedPriceChange, naiveSpendChange, vendorPrices, type Snapshot } from '../data'
import type { RefreshState } from '../useLatestSnapshot'
import SnapshotTable from '../SnapshotTable'
import TimeSeriesSection from '../TimeSeriesSection'
import ComputePrice from './ComputePrice'
import UnitEconomics from './UnitEconomics'
import TimeSeriesChart from '../TimeSeriesChart'
import type { TsSeries } from '../series'
import { TabLink } from '../nav'
import { TableWrap } from '../../../components/ui'

const pct = (v: number, digits = 1) => Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(digits)}%` : '—'
const usd = (v: number) => `$${v.toFixed(2)}`
/** 百分点读数：0 不带正负号 */
const pp = (v: number) => Math.abs(v) < 0.05 ? '0%' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`
const md = (d: string) => d.slice(5, 10)

/** 本页签各节（页内跳转） */
const JUMPS: Array<{ id: string; label: string }> = [
  { id: 'ate-ramp', label: '企业实付单价' },
  { id: 'ate-price', label: '官方标价' },
  { id: 'ate-compute', label: 'GPU 租价' },
  { id: 'ate-unit', label: '利润杠杆' },
  { id: 'ate-ts-epoch', label: '历史：能力越来越便宜' },
]

const REFRESH_TEXT: Record<RefreshState, string> = {
  idle: '',
  loading: '正在向 Ramp 取最新一期…',
  newer: '已取到更新的一期，仅本次浏览显示；每周一、四自动保存。',
  same: '已是最新一期，无需更新。',
  error: '暂时取不到 Ramp 数据，仍显示已保存的一期。',
}

function DataBar({ snapshot, saved, state, refresh }: { snapshot: Snapshot; saved: Snapshot; state: RefreshState; refresh: () => void }): JSX.Element {
  return (
    <div className="ate-databar">
      <p>
        <b>数据截至 {snapshot.weekEnding} 当周</b>（对比 {snapshot.comparedWeekEnding} 当周）
        {snapshot.weekEnding !== saved.weekEnding && <span className="ate-tag">未保存</span>}
        <small>已保存最新一期：{saved.weekEnding} · 来源 Ramp AI Index · 每周一、四自动更新</small>
      </p>
      <button type="button" className="ate-reset" onClick={refresh} disabled={state === 'loading'}>
        <RefreshCw size={15} aria-hidden="true" />{state === 'loading' ? '刷新中…' : '刷新最新数据'}
      </button>
      <p className="ate-status" role="status" aria-live="polite">{REFRESH_TEXT[state]}</p>
    </div>
  )
}


const OFFICIAL_PRICE_URL: Record<string, string> = {
  Anthropic: 'https://www.anthropic.com/pricing',
  OpenAI: 'https://openai.com/api/pricing/',
}

/** Ramp 历次快照：四周用量、估算花费、反推单价的变化（%） */
function snapshotTrend(history: Snapshot[]): TsSeries[] {
  const pts = (f: (s: Snapshot) => number) => history.map(s => ({ t: s.weekEnding, v: f(s) * 100, note: `对比 ${s.comparedWeekEnding} 当周` }))
  return [
    { key: 'usage', label: 'Token 用量', tone: 3, source: 'Ramp Tokenomics 表', points: pts(s => s.tokenUsage) },
    { key: 'spend', label: '估算花费', tone: 1, source: 'Ramp Tokenomics 表', points: pts(s => s.tokenSpend) },
    { key: 'price', label: '同口径单价（反推）', tone: 5, dashed: true, source: '（1 + 花费）÷（1 + 用量）− 1', points: pts(s => impliedPriceChange(s.tokenSpend, s.tokenUsage)) },
  ]
}

/** 价格与成本页签：Ramp 估算单价与花费、官方标价、GPU 租价、利润杠杆、Epoch 历史 */
export default function PriceTab({ snapshot, saved, history, state, refresh }: { snapshot: Snapshot; saved: Snapshot; history: Snapshot[]; state: RefreshState; refresh: () => void }): JSX.Element {
  const RAMP_WEEKLY = { tokenUsage: snapshot.tokenUsage, tokenSpend: snapshot.tokenSpend, openaiAnthropicBlendedPrice: snapshot.price.combined.change }
  const vendors = vendorPrices(snapshot)
  const trackedShare = Object.values(snapshot.spendShare).reduce((sum, v) => sum + v.now, 0)
  const implied = impliedPriceChange(RAMP_WEEKLY.tokenSpend, RAMP_WEEKLY.tokenUsage)
  const naive = naiveSpendChange(RAMP_WEEKLY.tokenUsage, RAMP_WEEKLY.openaiAnthropicBlendedPrice)
  const trend = snapshotTrend(history)
  const first = history[0]
  return (
    <>
    <nav className="ate-jump" aria-label="价格与成本：本页各节">
      <span>本页：</span>
      {JUMPS.map(j => <TabLink key={j.id} tab="price" section={j.id}>{j.label}</TabLink>)}
    </nav>
    <section className="ate-section" aria-labelledby="ate-ramp">
      <h2 id="ate-ramp">企业样本：单价在跌，花费{snapshot.tokenSpend < 0 ? '最新一期转为下降' : '增长慢于用量'}</h2>
      <p>Ramp 的 Tokenomics 表每 1–2 周换一期，比较的是当周与 4 周前的同一周。最新一期（{snapshot.weekEnding} 当周）用量 {pct(snapshot.tokenUsage)}、估算花费 {pct(snapshot.tokenSpend)}，同口径单价 {pct(implied)}。{first && first.weekEnding !== snapshot.weekEnding && <>和首期（{first.weekEnding}）的用量 {pct(first.tokenUsage)}、花费 {pct(first.tokenSpend)} 比，用量增速一路回落，花费{snapshot.tokenSpend < 0 ? '已经转负' : '也在放慢'}。</>}</p>
      <DataBar snapshot={snapshot} saved={saved} state={state} refresh={refresh} />
      <TimeSeriesChart title="Ramp 各期：用量、花费与单价的四周变化" unit="%，当周对比 4 周前" series={trend} format={pp}>
        <p>三条线的关系：花费 ≈ 用量 × 单价。用量线在花费线上方，差距就是降价；花费线跌到 0 以下，说明降价已经盖过了用量增长。</p>
        <p className="ate-note">花费按 API 标价估算，不一定是实际账单；样本只含用 Ramp Token 支出管理产品的美国企业，新客户接入会影响各期数字。</p>
      </TimeSeriesChart>
      <TimeSeriesSection snapshots={history} groups={['rampPrice']} heading="" intro={false} />
      <BarChart
        title="最新一期：四个数字"
        unit={` · ${snapshot.weekEnding} 当周对比 ${snapshot.comparedWeekEnding} 当周`}
        format={v => pct(v)}
        bars={[
          { label: 'Token 用量', value: RAMP_WEEKLY.tokenUsage, tone: 'a' },
          { label: '估算花费', value: RAMP_WEEKLY.tokenSpend, tone: 'a' },
          { label: '同口径单价（反推）', value: implied, tone: 'b' },
          { label: '两家综合单价（OpenAI + Anthropic）', value: RAMP_WEEKLY.openaiAnthropicBlendedPrice, tone: 'b' },
        ]}
      />
      <details className="ate-sources">
        <summary>为什么不能把用量和综合单价直接相乘</summary>
        <p>{(1 + snapshot.tokenUsage).toFixed(3)} × {(1 + snapshot.price.combined.change).toFixed(3)} − 1 = <b>{pct(naive)}</b>，而 Ramp 报告的花费变化是 <b>{pct(RAMP_WEEKLY.tokenSpend)}</b>。用量与花费覆盖 Ramp 跟踪的<b>全部模型供应商</b>，综合单价只覆盖 <b>OpenAI 与 Anthropic</b>。同口径单价应由花费与用量反推：{(1 + snapshot.tokenSpend).toFixed(3)} ÷ {(1 + snapshot.tokenUsage).toFixed(3)} − 1 = <b>{pct(implied)}</b>。</p>
      </details>
      <TableWrap label="加权单价走势" className="ate-table-wrap">
        <table className="ate-vendor-table">
          <caption className="ate-caption">每百万 Token 综合价格（美元，按客户实际型号组合加权，非官方标价；{snapshot.comparedWeekEnding} 当周 → {snapshot.weekEnding} 当周）</caption>
          <thead><tr><th>供应商</th><th><abbr title={`${snapshot.comparedWeekEnding} 当周`}>{md(snapshot.comparedWeekEnding)}</abbr></th><th><abbr title={`${snapshot.weekEnding} 当周`}>{md(snapshot.weekEnding)}</abbr></th><th>变化</th><th>花费份额</th></tr></thead>
          <tbody>{vendors.map(v => (
            <tr key={v.name}><th scope="row">{v.name}</th><td>{usd(v.before)}</td><td>{usd(v.after)}</td><td>{pct(v.reportedChange)}</td><td>{v.spendShare ? pct(v.spendShare, 1).replace('+', '') : '—'}</td></tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p className="ate-note">OpenAI 降得更快，可能包含客户改用便宜型号；Ramp 跟踪的五家供应商花费份额合计 {(trackedShare * 100).toFixed(1)}%。不能由此判断谁的利润率更高：推理成本、渠道分成与产品结构都不同。</p>
      {history.length > 1 && <details className="ate-sources" id="ate-history">
        <summary>历次快照（{history.length} 期，可排序、可下载）</summary>
        <p>每周一、四自动抓取；2026-10-23 当周原先漏抓，已从网页存档补齐，表中注明了每期来自哪次存档。</p>
        <SnapshotTable history={history} />
      </details>}
    </section>

    <section className="ate-section" aria-labelledby="ate-price">
      <h2 id="ate-price">官方标价：同档新一代普遍降价</h2>
      <p>每百万 Token 输入 / 输出的官方标价（美元），同档新旧型号比较，2026-11-28 查看。标价下降不等于客户实际单价同幅下降：Ramp 的综合单价还包含客户在型号之间的迁移。</p>
      <TableWrap label="官方标价列表" className="ate-table-wrap">
        <table className="ate-pricelist">
          <thead><tr><th>对象</th><th>变化</th><th>来源</th></tr></thead>
          <tbody>{PRICE_EVENTS.map(e => {
            const url = Object.entries(OFFICIAL_PRICE_URL).find(([k]) => e.item.startsWith(k))?.[1]
            return <tr key={e.item}><th scope="row">{e.item}</th><td>{e.change}</td><td>{url ? <a href={url} target="_blank" rel="noopener noreferrer">{e.status}</a> : <span className="ate-tag">{e.status}</span>}</td></tr>
          })}</tbody>
        </table>
      </TableWrap>
    </section>

      <ComputePrice />
      <UnitEconomics snapshot={snapshot} />
      <TimeSeriesSection snapshots={history} groups={['epoch']} heading="历史背景：同样的能力越来越便宜（2021–2025）" intro={false} />
    </>
  )
}
