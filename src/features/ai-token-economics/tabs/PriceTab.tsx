import React from 'react'
import { RefreshCw } from 'lucide-react'
import BarChart, { PairChart } from '../BarChart'
import { PRICE_EVENTS, changeOf, impliedPriceChange, naiveSpendChange, vendorPrices, type Snapshot } from '../data'
import type { RefreshState } from '../useLatestSnapshot'
import SnapshotTable from '../SnapshotTable'
import TimeSeriesSection from '../TimeSeriesSection'
import ComputePrice from './ComputePrice'

const pct = (v: number, digits = 1) => Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(digits)}%` : '—'
const usd = (v: number) => `$${v.toFixed(2)}`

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


/** 价格页签：Ramp 实付单价、历次快照、官方标价变化、Epoch 同等能力最低价 */
export default function PriceTab({ snapshot, saved, history, state, refresh }: { snapshot: Snapshot; saved: Snapshot; history: Snapshot[]; state: RefreshState; refresh: () => void }): JSX.Element {
  const RAMP_WEEKLY = { tokenUsage: snapshot.tokenUsage, tokenSpend: snapshot.tokenSpend, openaiAnthropicBlendedPrice: snapshot.price.combined.change }
  const vendors = vendorPrices(snapshot)
  const trackedShare = Object.values(snapshot.spendShare).reduce((sum, v) => sum + v.now, 0)
  const implied = impliedPriceChange(RAMP_WEEKLY.tokenSpend, RAMP_WEEKLY.tokenUsage)
  const naive = naiveSpendChange(RAMP_WEEKLY.tokenUsage, RAMP_WEEKLY.openaiAnthropicBlendedPrice)
  return (
    <>
    <section className="ate-section" aria-labelledby="ate-ramp">
      <h2 id="ate-ramp">二、Token 需求增速 vs 价格下降速度</h2>
      <DataBar snapshot={snapshot} saved={saved} state={state} refresh={refresh} />
      <p>Ramp 企业样本，{snapshot.weekEnding} 当周对比 {snapshot.comparedWeekEnding} 当周（对应周比较，不是累计）：</p>
      <BarChart
        title="Ramp 样本：对应周变化"
        format={v => pct(v)}
        bars={[
          { label: 'Token 用量', value: RAMP_WEEKLY.tokenUsage, tone: 'a' },
          { label: 'Token 总支出', value: RAMP_WEEKLY.tokenSpend, tone: 'a' },
          { label: '平均单价（反推）', value: implied, tone: 'b' },
          { label: 'OpenAI+Anthropic 综合单价', value: RAMP_WEEKLY.openaiAnthropicBlendedPrice, tone: 'b' },
        ]}
      />
      <div className="ate-callout">
        <h3>三个数字为什么算不拢</h3>
        <p>{(1 + snapshot.tokenUsage).toFixed(3)} × {(1 + snapshot.price.combined.change).toFixed(3)} − 1 = <b>{pct(naive)}</b>，而 Ramp 报告的支出增长是 <b>{pct(RAMP_WEEKLY.tokenSpend)}</b>。原因是范围不同：</p>
        <ul>
          <li>{pct(snapshot.tokenUsage)} 与 {pct(snapshot.tokenSpend)} 是 Ramp 跟踪的<b>全部模型供应商</b>的总量和总支出；</li>
          <li>{pct(snapshot.price.combined.change)} 只是 <b>OpenAI 与 Anthropic</b> 两家的综合单价，不能直接相乘；</li>
          <li>同口径平均单价应由总支出与总用量反推：{(1 + snapshot.tokenSpend).toFixed(2)} ÷ {(1 + snapshot.tokenUsage).toFixed(3)} − 1 = <b>{pct(implied)}</b>（可复算）。</li>
        </ul>
      </div>
      <PairChart
        title="每百万 Token 综合价格"
        unit=" · 美元，按实际模型组合加权，非官方标价"
        format={usd}
        groups={vendors.map(v => ({ label: v.name, before: v.before, after: v.after }))}
        legend={[`前（${snapshot.comparedWeekEnding} 当周）`, `后（${snapshot.weekEnding} 当周）`]}
      />
      <div className="ate-table-wrap">
        <table>
          <thead><tr><th>供应商</th><th>降价前</th><th>最新</th><th>披露降幅</th><th>由前后价复算</th><th>最新支出份额</th></tr></thead>
          <tbody>{vendors.map(v => (
            <tr key={v.name}><th scope="row">{v.name}</th><td>{usd(v.before)}</td><td>{usd(v.after)}</td><td>{pct(v.reportedChange)}</td><td>{pct(changeOf(v.before, v.after))}</td><td>{v.spendShare ? pct(v.spendShare, 1).replace('+', '') : '—'}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <p className="ate-note">复算与披露降幅的差异来自价格已四舍五入到分。OpenAI 降价更快，可能包含客户改用便宜模型的效应；Ramp 跟踪的五家供应商支出份额合计 {(trackedShare * 100).toFixed(1)}%。不能由此判断谁的利润率更高：推理成本、渠道分成与产品结构都不同。</p>
    </section>

    {history.length > 1 && <section className="ate-section" aria-labelledby="ate-history">
      <h2 id="ate-history">历次快照</h2>
      <p>Ramp Tokenomics 表每 1–2 周换一期。每周一、四自动抓取；2026-10-23 当周原先漏抓，已从互联网档案馆的网页存档补齐，表中注明了每期来自哪次存档。</p>
      <SnapshotTable history={history} />
    </section>}

    <section className="ate-section" aria-labelledby="ate-price">
      <h2 id="ate-price">五、近期价格变化</h2>
      <p>每百万 Token 输入 / 输出的官方标价（美元），同档新旧型号比较，2026-11-28 查看。标价下降不等于客户实际单价同幅下降：Ramp 的综合单价还包含客户在型号之间的迁移。</p>
      <div className="ate-table-wrap">
        <table>
          <thead><tr><th>对象</th><th>变化</th><th>来源</th></tr></thead>
          <tbody>{PRICE_EVENTS.map(e => <tr key={e.item}><th scope="row">{e.item}</th><td>{e.change}</td><td><span className="ate-tag">{e.status}</span></td></tr>)}</tbody>
        </table>
      </div>
    </section>

      <ComputePrice />
      <TimeSeriesSection snapshots={history} groups={['epoch']} heading="长期视角：同样的能力越来越便宜" intro={false} />
    </>
  )
}
