// 「组合跟踪：对比 QQQ / SPY」：按研究持仓记录的份额从建仓日起买入持有，和同样本金买 QQQ、SPY 比。只读计划文档。
import React, { useMemo, useState } from 'react'
import { BENCHMARKS, computeTracking, trackInputs, type TrackedRow } from '../tracking'
import type { PlanDocument } from '../types'
import { TrackingChart, type ChartLine } from './TrackingChart'
import { usePriceData } from './usePriceData'

const pct = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}`
const usd = (v: number, digits = 0): string =>
  `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const tone = (v: number | null | undefined): string | undefined => (v === null || v === undefined || v === 0 ? undefined : v > 0 ? 'is-up' : 'is-down')

type SortKey = 'label' | 'w0' | 'w1' | 'ret' | 'contrib'
const SORT_LABEL: Record<SortKey, string> = { label: '持仓', w0: '起点权重', w1: '现在权重', ret: '收益', contrib: '贡献（百分点）' }
const SERIES_LABEL: Record<string, string> = { portfolio: '我的组合', QQQ: 'QQQ', SPY: 'SPY' }

export function ModelTrackingView({ doc, active = true }: { doc: PlanDocument; active?: boolean }): JSX.Element {
  const inputs = useMemo(() => trackInputs(doc.research), [doc.research])
  const symbols = useMemo(
    () => (inputs.positions.length ? [...inputs.positions.map(p => p.symbol).filter((s): s is string => !!s), ...BENCHMARKS] : []),
    [inputs.positions],
  )
  const prices = usePriceData(symbols, active)
  const [startInput, setStartInput] = useState('')
  const [mode, setMode] = useState<'usd' | 'index'>('index')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'contrib', dir: -1 })

  const result = useMemo(
    () => (prices.status === 'done' ? computeTracking({ positions: inputs.positions, cashUsd: inputs.cashUsd, book: prices.book, start: startInput || null }) : null),
    [prices.status, prices.book, inputs, startInput],
  )

  const intro = (
    <p className="ip-muted">
      这是按记录份额算的模型组合（纸面组合）：从建仓日起一直持有，不加减仓；价格用本站复权收盘价，分红按再投资算，不算交易费用和税。
      QQQ、SPY 用同一天、同样本金（起点组合市值，含记录的现金）买入作对比。
    </p>
  )

  if (!inputs.positions.length) {
    return (
      <section className="ip-track" aria-labelledby="ip-track-title">
        <h2 id="ip-track-title" className="ip-h2">组合跟踪：对比 QQQ / SPY</h2>
        {intro}
        <p className="ip-muted" role="status">
          还没有记了份额的研究持仓。在「配置类别 → 批量添加研究持仓」里给每行写上比例（如 <code>| 15%</code>）并填总资金，会按收盘价算好股数；也可以在每条的原币明细里填份额。
        </p>
      </section>
    )
  }

  if (!result) {
    return (
      <section className="ip-track" aria-labelledby="ip-track-title">
        <h2 id="ip-track-title" className="ip-h2">组合跟踪：对比 QQQ / SPY</h2>
        {intro}
        <p className="ip-muted" role="status">{prices.status === 'error' ? '价格清单没有载入，稍后再试。' : '正在载入收盘价…'}</p>
      </section>
    )
  }

  const excludedNote =
    result.state !== 'no-benchmark' && result.excluded.length > 0 ? (
      <p className="ip-muted" data-testid="ip-track-excluded">
        暂无价格、未计入：
        {result.excluded.map(e => `${e.label}${e.reason === 'no-start-price' ? '（起点那天还没有价格）' : ''}`).join('、')}。
        本站只有部分美股、ETF 和比特币的日线。
      </p>
    ) : null
  const noSharesNote = inputs.noShares.length ? <p className="ip-muted">没记份额、未计入：{inputs.noShares.join('、')}。</p> : null

  if (result.state !== 'ok') {
    return (
      <section className="ip-track" aria-labelledby="ip-track-title">
        <h2 id="ip-track-title" className="ip-h2">组合跟踪：对比 QQQ / SPY</h2>
        {intro}
        {(result.state === 'no-start' || result.state === 'no-dates') && (
          <label className="ip-field">
            <span>起点</span>
            <input type="date" value={startInput} onChange={e => setStartInput(e.target.value)} />
          </label>
        )}
        <p className="ip-warn" role="status">
          {result.state === 'no-start'
            ? '这些持仓还没有估值日（没折算人民币市值），不知道从哪天算起：请选一个起点。'
            : result.state === 'no-benchmark'
            ? `基准价格没有载入（${result.missing.join('、')}），暂时比不了。`
            : result.state === 'no-dates'
              ? `${result.start} 之后还没有共同的收盘价。`
              : '记了份额的持仓都没有本站价格，暂时算不了。'}
        </p>
        {excludedNote}
        {noSharesNote}
      </section>
    )
  }

  const lines: ChartLine[] = [
    { key: 'portfolio', label: SERIES_LABEL.portfolio, values: result.nav },
    ...BENCHMARKS.map(b => ({ key: b, label: SERIES_LABEL[b], values: result.bench[b] })),
  ].map(l => (mode === 'index' ? { ...l, values: l.values.map(v => (v / result.capital) * 100) } : l))
  const s = result.summary
  const sorted = [...result.rows].sort((a: TrackedRow, b: TrackedRow) =>
    sort.key === 'label' ? a.label.localeCompare(b.label, 'zh') * sort.dir : (a[sort.key] - b[sort.key]) * sort.dir,
  )
  const navEnd = result.nav[result.nav.length - 1]
  const toggleSort = (key: SortKey): void =>
    setSort(cur => (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: key === 'label' ? 1 : -1 }))

  return (
    <section className="ip-track" aria-labelledby="ip-track-title">
      <h2 id="ip-track-title" className="ip-h2">组合跟踪：对比 QQQ / SPY</h2>
      {intro}
      <div className="ip-track-controls">
        <label className="ip-field">
          <span>起点</span>
          <input
            type="date"
            value={startInput || result.defaultStart || result.start}
            max={result.end}
            onChange={e => setStartInput(e.target.value === result.defaultStart ? '' : e.target.value)}
          />
        </label>
        {startInput && (
          <button type="button" className="tool-btn ip-btn" onClick={() => setStartInput('')}>
            回到建仓日
          </button>
        )}
        <div className="ip-seg" role="group" aria-label="纵轴">
          <button type="button" aria-pressed={mode === 'index'} onClick={() => setMode('index')}>
            起点 = 100
          </button>
          <button type="button" aria-pressed={mode === 'usd'} onClick={() => setMode('usd')}>
            美元市值
          </button>
        </div>
      </div>
      <p className="ip-muted">
        起点 {result.start}（{startInput ? '你选的日期' : '各条估值日里最早的一天'}{startInput && result.start !== startInput ? '，顺延到下一个交易日' : ''}），截至 {result.end}，
        本金 {usd(result.capital, 2)}{result.cashUsd > 0 ? `（含现金 ${usd(result.cashUsd, 2)}）` : ''}。
        {result.cappedBy ? ` 有持仓的价格只更新到 ${result.cappedBy}，整体截至这天。` : ''}
        {startInput ? ' 换了起点就是假设同样的份额从那天起持有，和实际建仓不同。' : ''}
      </p>

      {s ? (
        <>
          <div className="ip-track-cards" data-testid="ip-track-summary">
            <div className="ip-track-card">
              <span>组合收益</span>
              <strong className={tone(s.portfolio.totalReturn)}>{pct(s.portfolio.totalReturn, 2)}</strong>
              <small>{s.portfolio.annualized !== null ? `年化 ${pct(s.portfolio.annualized)}` : '满一年后显示年化'} · 现值 {usd(navEnd)}</small>
            </div>
            <div className="ip-track-card">
              <span>最大回撤（起点以来）</span>
              <strong>{pct(s.portfolio.drawdown.depth)}</strong>
              <small>{s.portfolio.drawdown.depth < 0 ? `${s.portfolio.drawdown.peak} → ${s.portfolio.drawdown.trough}` : '还没有回撤'}</small>
            </div>
            {BENCHMARKS.map(b => {
              const ex = s.portfolio.totalReturn - s.bench[b].totalReturn
              const exAnn = s.portfolio.annualized !== null && s.bench[b].annualized !== null ? s.portfolio.annualized - s.bench[b].annualized : null
              return (
                <div className="ip-track-card" key={b}>
                  <span>对比 {b}</span>
                  <strong className={tone(ex)}>{pts(ex)} 个百分点</strong>
                  <small>
                    {b} {pct(s.bench[b].totalReturn, 2)}，回撤 {pct(s.bench[b].drawdown.depth)}
                    {exAnn !== null ? `；年化差 ${pts(exAnn)}` : ''}
                  </small>
                </div>
              )
            })}
          </div>
          <TrackingChart
            dates={result.dates}
            lines={lines}
            tickFormat={v => (mode === 'index' ? v.toFixed(0) : v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v.toFixed(0)}`)}
            format={(v, l) => {
              const base = l.values[0]
              return `${mode === 'index' ? v.toFixed(1) : usd(v)}（${pct(base > 0 ? v / base - 1 : 0)}）`
            }}
            label={`组合与 QQQ、SPY 的${mode === 'index' ? '起点 = 100 指数' : '美元市值'}走势：${result.start} 至 ${result.end}，共 ${result.dates.length} 个交易日。组合 ${pct(s.portfolio.totalReturn, 2)}，QQQ ${pct(s.bench.QQQ.totalReturn, 2)}，SPY ${pct(s.bench.SPY.totalReturn, 2)}。`}
          />
          <ul className="ip-track-legend" aria-hidden="true">
            {lines.map(l => (
              <li key={l.key} data-series={l.key}>
                {l.label}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="ip-muted" role="status" data-testid="ip-track-waiting">
          建仓日之后还没有新的收盘价。下一个美股交易日收盘、价格更新后，这里开始画走势。
        </p>
      )}

      <div className="ip-table-wrap">
        <table className="ip-table ip-track-table ip-stack-table">
          <caption>每条持仓的收益与贡献</caption>
          <thead>
            <tr>
              {(Object.keys(SORT_LABEL) as SortKey[]).map(k => (
                <th key={k} scope="col" aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="ip-sort" onClick={() => toggleSort(k)}>
                    {SORT_LABEL[k]}
                    <span aria-hidden="true">{sort.key === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.id}>
                <th scope="row">
                  {r.label}
                  <span className="ip-import-note">
                    {r.shares} 份 · {usd(r.p0, 2)} → {usd(r.p1, 2)}
                  </span>
                </th>
                <td className="ip-num" data-label="起点权重">{pct(r.w0).replace('+', '')}</td>
                <td className="ip-num" data-label="现在权重">{pct(r.w1).replace('+', '')}</td>
                <td className={`ip-num ${tone(r.ret) ?? ''}`} data-label="收益">{pct(r.ret)}</td>
                <td className={`ip-num ${tone(r.contrib) ?? ''}`} data-label="贡献（百分点）">{pts(r.contrib)}</td>
              </tr>
            ))}
            {result.cashUsd > 0 && (
              <tr>
                <th scope="row">现金</th>
                <td className="ip-num" data-label="起点权重">{pct(result.cashUsd / result.capital).replace('+', '')}</td>
                <td className="ip-num" data-label="现在权重">{pct(result.cashUsd / navEnd).replace('+', '')}</td>
                <td className="ip-num" data-label="收益">0.0%</td>
                <td className="ip-num" data-label="贡献（百分点）">0.00</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="ip-muted">贡献 = 这条持仓的盈亏 ÷ 起点本金，各条相加等于组合收益。涨跌颜色沿用本页：涨红跌绿。</p>
      {excludedNote}
      {noSharesNote}
    </section>
  )
}
