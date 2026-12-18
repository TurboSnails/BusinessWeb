import React, { useEffect, useMemo, useState } from 'react'
import { money } from './book'
import { BENCHMARKS, loadBenchmark, type BenchmarkMeta, type BenchmarkSeries } from './benchmarkData'
import { compare, MAX_LOOKBACK, percent, performance } from './performance'
import { kindLabels, type Report } from './types'
import './performance.css'

function valueClass(formatted: string) {
  if (formatted === '—') return 'ra-unavailable'
  return formatted.startsWith('+') ? 'ra-profit' : formatted.startsWith('−') ? 'ra-loss' : ''
}

function gap(account: number | null, index: number | null) {
  return account === null || index === null ? '—' : percent(account - index, ' 个百分点')
}

function useBenchmark(id: string) {
  const [request, setRequest] = useState(0)
  const [data, setData] = useState<{ id: string; series?: BenchmarkSeries; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    void loadBenchmark(id, controller.signal).then(series => {
      if (!controller.signal.aborted) setData({ id, series })
    }).catch(() => {
      if (!controller.signal.aborted) setData({ id, error: '基准数据暂不可用。个人收益仍按账本计算。' })
    })
    return () => controller.abort()
  }, [id, request])
  return { ...(data?.id === id ? data : {}), retry: () => { setData(undefined); setRequest(n => n + 1) } }
}

const sources = { initial: '期初', cash: '按现金余额', manual: '手填', missing: '待补' }

export function PerformancePanel({ report, asOf, onEdit, meta, setMeta }: {
  report: Report; asOf: string; onEdit?: () => void
  meta: BenchmarkMeta; setMeta: (benchmark: BenchmarkMeta) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const { series, error, retry } = useBenchmark(meta.id)
  const flows = useMemo(() => report.flows ?? [], [report.flows])
  const own = useMemo(() => performance(flows, asOf, report.totals?.ending ?? null), [asOf, flows, report.totals])
  const foreign = meta.currency !== 'CNY'
  const index = useMemo(() => series && compare(flows, asOf, series, foreign), [series, flows, asOf, foreign])
  const profit = report.totals?.profit ?? null
  const other = index?.profit ?? null
  const fallback = index?.prices.filter(q => q.date !== q.priceDate || q.date !== q.fxDate) ?? []
  const firstMissing = own.missing[0]
  const rows = [
    ['累计 TWR', percent(own.linked.rate), percent(index?.cumulative ?? null), gap(own.linked.rate, index?.cumulative ?? null)],
    ['年化 XIRR', percent(own.annual.rate), percent(index?.annual ?? null), gap(own.annual.rate, index?.annual ?? null)],
    ['净收益（元）', money(profit, true), money(other, true), profit !== null && other !== null ? money(profit - other, true) : '—'],
  ]
  return <section id="performance" className="ra-box ra-stack ra-performance">
    <div className="ra-line">
      <h2>收益率与基准</h2>
      <label>对比基准 <select value={meta.id} onChange={e => setMeta(BENCHMARKS.find(b => b.id === e.target.value) ?? BENCHMARKS[0])}>
        {BENCHMARKS.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
      </select></label>
    </div>
    <p className="ra-muted">{flows[0]?.date} 至 {asOf} · {own.span} 天 · {meta.basis}{foreign && ' · 按历史汇率折算人民币'}</p>
    <div className="ra-comparison">
      {own.linked.rate !== null && index?.cumulative != null && (
        <span className={valueClass(rows[0][3])}>
          {rows[0][3] === '0.00 个百分点' ? '累计表现与基准持平' :
            '累计表现' + (own.linked.rate > index.cumulative ? '领先' : '落后') + meta.label + ' ' + rows[0][3].replace(/^[+−]/, '')}
        </span>
      )}
      {own.span < 365 && <span className="ra-pending">不足一年 · 年化结果易放大波动</span>}
    </div>
    <table className="ra-score">
      <thead><tr><th scope="col">指标</th><th scope="col">我的账户</th><th scope="col">{meta.label}</th><th scope="col">账户减基准</th></tr></thead>
      <tbody>{rows.map(([title, account, benchmark, diff]) => <tr key={title}>
        <th scope="row">{title}</th><td className={valueClass(account)}>{account}</td><td>{benchmark}</td>
        <td className={valueClass(diff)}>{diff}</td>
      </tr>)}</tbody>
    </table>
    <p className="ra-muted">收益率差值按原始精度计算，四舍五入后可能与表中两数相减相差 0.01 个百分点。</p>
    <div className="ra-rate-notes" aria-live="polite">
      {error ? <p>{error} <button className="ra-text" onClick={retry}>重试</button></p> : !series && <p>正在读取基准行情…</p>}
      {firstMissing ? <p>计算 TWR 还需补 {own.missing.length} 笔估值，首笔为 {firstMissing.date} {kindLabels[firstMissing.kind]}前的账户总资产。</p>
        : own.linked.reason && <p>TWR 暂缺，{own.linked.reason}。</p>}
      {own.annual.reason && <p>XIRR 暂缺，{own.annual.reason}。</p>}
      {index?.reason && <p>基准对比受限，{index.reason}。</p>}
      {!!fallback.length && <p>{fallback.length} 个日期沿用最近可用数据，具体收盘日和汇率日见下方明细。</p>}
    </div>
    {onEdit && flows.some(f => f.source === 'manual' || f.source === 'missing') &&
      <button className="ra-btn" onClick={onEdit}>{firstMissing ? '补充资金变动前估值' : '编辑资金变动前估值'}</button>}
    <div className="ra-rate-guide">
      <p><b>TWR</b> 看投资本身的累计表现，剔除资金进出的影响。基准按全程持有计算。</p>
      <p><b>XIRR</b> 看实际资金的年化回报。基准按同日同额投入和取出，净收益也按这套流水算。</p>
    </div>
    <details className="ra-rate-detail" onToggle={e => setExpanded(e.currentTarget.open)}>
      <summary>核对资金变动、分段收益和基准取价</summary>
      {expanded && <>
        <p>首次投入前按零计，首日连续入金和期初持仓合并视作起始本金。仅有现金且汇率齐全时自动折算。买卖、换汇、分红和费用均留在账户内。</p>
        <div className="ra-scroll" tabIndex={0} role="region" aria-label="外部资金进出">
          <table><thead><tr><th>日期</th><th>类型</th><th>账户增减</th><th>变动前总资产</th><th>依据</th></tr></thead>
            <tbody>{flows.map(f => <tr key={f.id}><td>{f.date}</td><td>{kindLabels[f.kind]}</td><td>{money(f.amount, true)}</td><td>{money(f.before)}</td><td>{sources[f.source]}</td></tr>)}</tbody>
          </table>
        </div>
        {!!own.linked.segments.length && <div className="ra-scroll" tabIndex={0} role="region" aria-label="TWR 分段明细">
          <table><thead><tr><th>区间</th><th>期初（变动后）</th><th>期末（变动前）</th><th>分段收益率</th></tr></thead>
            <tbody>{own.linked.segments.map((s, i) => <tr key={i}><td>{s.from} → {s.to}</td><td>{money(s.start)}</td><td>{money(s.end)}</td><td>{percent(s.rate)}</td></tr>)}</tbody>
          </table>
        </div>}
        <p>各段的期末与期初资产比相乘后减一得到 TWR。XIRR 将期末资产视为收回，以实际间隔天数和每年 365 天求解。无法确认唯一解或年化超出 −99% 至 +1,000% 时留空。</p>
        {series && <p>{series.source}。收盘和汇率各自最多向前取 {MAX_LOOKBACK} 个自然日，按日期匹配，未模拟盘中成交、交易税费和整数份额限制。</p>}
        {index && !!index.prices.length && <div className="ra-scroll" tabIndex={0} role="region" aria-label="基准取价明细">
          <table><thead><tr><th>账本日期</th><th>收盘日</th><th>收盘值</th>{foreign && <><th>汇率日</th><th>人民币中间价</th></>}</tr></thead>
            <tbody>{index.prices.map(q => <tr key={q.date}><td>{q.date}</td><td>{q.priceDate}</td><td>{q.price}</td>{foreign && <><td>{q.fxDate}</td><td>{q.fx}</td></>}</tr>)}</tbody>
          </table>
        </div>}
      </>}
    </details>
  </section>
}
