// 「我的持仓」顶部的深色重点块：当前市值、当日 / 累计盈亏、走势图、对比 QQQ / SPY、最大回撤、可用现金。
// 走势起点、纵轴写法和口径收在块底的「走势设置与口径」里。只放算得出来的数字；没有行情或行情过期都写明。
import React from 'react'
import { ChevronRight } from 'lucide-react'
import { dayDiff, nyClock } from '../../combined-strategy/qqqRisk'
import type { OwnerMarks } from '../ownerMarks'
import { sumProfit, type ProfitRow } from '../ownerProfit'
import { BENCHMARKS, type TrackingResult } from '../tracking'
import { ProfitValue } from './ProfitValue'
import { pct, rfTone, usd } from './profitFormat'

export type TrackingOk = Extract<TrackingResult, { state: 'ok' }>
export type ChartMode = 'usd' | 'index'

/** 报价距今超过这么多自然日就提示过期，与每日页同一条线 */
const STALE_DAYS = 5
const points = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)} 个百分点`
const signedUsd = (v: number): string => (Math.abs(v) < 0.5 ? '$0' : `${v > 0 ? '+' : ''}${usd(v)}`)

export function HoldingsHero({ marks, holdings, ok, value, recordedTotal, availableCash, reserveLabel, securityLabel, themeCount, chart, start, onStart, mode, onMode }: {
  marks?: OwnerMarks
  holdings: ProfitRow[]
  ok: TrackingOk | null
  value: number
  recordedTotal: number
  availableCash: number
  /** 已从现金里扣除的预留仓名称 */
  reserveLabel?: string
  securityLabel: string
  themeCount: number
  chart: React.ReactNode
  /** 自选起点；空字符串 = 建仓日 */
  start: string
  onStart: (day: string) => void
  mode: ChartMode
  onMode: (mode: ChartMode) => void
}): JSX.Element {
  const s = ok?.summary ?? null
  const capital = ok ? ok.capital : recordedTotal
  const gain = s ? value - capital : 0
  const totalReturn = s ? s.portfolio.totalReturn : 0
  const daily = sumProfit(holdings, 'daily')
  const cumulative = sumProfit(holdings, 'cumulative')
  const annual = s?.portfolio.annualized != null ? `年化 ${pct(s.portfolio.annualized)}` : '满一年后显示年化'
  const count = holdings.filter(r => !r.cash).length
  const cashShare = value > 0 ? `${((availableCash / value) * 100).toFixed(reserveLabel ? 2 : 1)}%` : '—'
  const age = marks?.hasMark ? dayDiff(marks.asOf.slice(0, 10), nyClock(new Date()).date) : 0
  const warning = !marks ? null
    : !marks.hasMark ? '还没有建仓后的报价，市值按建仓价暂计。'
      : age > STALE_DAYS ? `报价停在 ${marks.asOf.slice(0, 10)}，距今 ${age} 天，可能已过期。` : null

  return (
    <section className="rf-hero hf-hero" aria-labelledby="ip-overview-title" data-testid="ip-kpis" data-waiting={s ? undefined : 'true'}>
      <h2 id="ip-overview-title" className="ip-sr-only">我的持仓与收益</h2>
      <div className="hf-hero__grid">
        <div role="group" aria-label="持仓盈亏">
          <p className="rf-sub">当前市值 · {marks ? marks.label : `本金 ${usd(capital)}`}</p>
          <strong className="rf-hero__big">{usd(value, marks ? 2 : 0)}</strong>
          {warning && <p className="hf-hero__warn" role="status">{warning}</p>}
          <div className="rf-pair">
            {marks ? <>
              <div>
                <span className="rf-sub">当日盈亏</span>
                <strong className={rfTone(daily?.amount)}><ProfitValue profit={daily} /></strong>
              </div>
              <div data-testid="ip-track-summary">
                <span className="rf-sub">累计盈亏</span>
                <strong className={rfTone(cumulative?.amount)}><ProfitValue profit={cumulative} /></strong>
              </div>
            </> : (
              <div data-testid="ip-track-summary">
                <span className="rf-sub">累计收益</span>
                <strong className={rfTone(totalReturn)}>{signedUsd(gain)} <em>{pct(totalReturn, 2)}</em></strong>
                <span className="rf-sub">{s ? `${annual} · 最大回撤 ${pct(s.portfolio.drawdown.depth)}` : '下一个收盘后开始计算'}</span>
              </div>
            )}
            {marks && start && (
              <div data-testid="ip-period-summary">
                <span className="rf-sub">区间盈亏</span>
                <strong className={rfTone(totalReturn)}>{s ? <>{gain > 0 ? '+' : ''}{usd(gain, 2)} <em>{pct(totalReturn, 2)}</em></> : '—'}</strong>
              </div>
            )}
          </div>
          {marks && <p className="rf-sub hf-hero__basis">
            当日：{!marks.hasMark ? '等待建仓后首次报价' : !daily ? '缺少昨收价' : marks.asOf.slice(0, 10) + (marks.entryDay ? ' 从建仓起算' : ' 较上一交易日收盘')} · 累计：自 {marks.start} 建仓以来
          </p>}
        </div>
        <div className="hf-hero__chart">{chart}</div>
      </div>
      <div className="rf-hero__foot hf-hero__kpis">
        {BENCHMARKS.map(b => (
          <div key={b}>
            <span className="rf-sub">对比 {b}</span>
            <strong>{s ? points(s.portfolio.totalReturn - s.bench[b].totalReturn) : '—'}</strong>
          </div>
        ))}
        <div>
          <span className="rf-sub">最大回撤</span>
          <strong>{s ? pct(s.portfolio.drawdown.depth, 2) : '—'}</strong>
        </div>
        <div>
          <span className="rf-sub">{marks || reserveLabel ? '可用现金' : '现金占比'}</span>
          <strong>{cashShare} · {usd(availableCash, marks ? 2 : 0)}</strong>
        </div>
      </div>
      <details className="hf-hero__more">
        <summary className="summary-plain">走势设置与口径 <ChevronRight className="rf-chevron" aria-hidden="true" size={14} /></summary>
        {/* 建仓后还没有新收盘时起点只能是建仓日，先不显示选择器；自己选过起点的仍保留「回到建仓日」 */}
        {ok && (s || start) && (
          <div className="hf-hero__controls">
            <label>
              <span>起点</span>
              <input
                type="date"
                value={start || ok.defaultStart || ok.start}
                min={marks ? ok.defaultStart ?? undefined : undefined}
                max={ok.end}
                onChange={e => {
                  if (marks && !e.target.validity.valid) return
                  onStart(e.target.value === ok.defaultStart ? '' : e.target.value)
                }}
              />
            </label>
            {start && <button type="button" onClick={() => onStart('')}>回到建仓日</button>}
            {s && (
              <div role="group" aria-label="纵轴">
                <button type="button" aria-pressed={mode === 'index'} onClick={() => onMode('index')}>起点 = 100</button>
                <button type="button" aria-pressed={mode === 'usd'} onClick={() => onMode('usd')}>美元市值</button>
              </div>
            )}
          </div>
        )}
        <p className="rf-sub">
          {ok ? <>
            起点 {ok.start}（{start ? '你选的日期' : '建仓日'}{start && ok.start !== start ? '，顺延到下一个交易日' : ''}）· 截至 {marks?.asOf ?? ok.end}{marks && marks.asOf.length > 10 && ' 美东时间'} · 本金{' '}
            {usd(ok.capital, 2)}
            {ok.cashUsd > 0 ? `（含现金 ${usd(ok.cashUsd, 2)}）` : ''}。
            {ok.cappedBy ? ` 有持仓的价格只更新到 ${ok.cappedBy}，整体截至这天。` : ''}
            {start && (marks ? ' 切换区间不影响当日盈亏和建仓以来的累计盈亏。' : ' 换了起点就是假设同样的份额从那天起持有，和实际建仓不同。')}
          </> : `按建仓时记录的金额：本金 ${usd(recordedTotal, 2)}。`}
        </p>
        <p className="rf-sub">
          {s ? BENCHMARKS.map(b => `${b} ${pct(s.bench[b].totalReturn, 2)}，回撤 ${pct(s.bench[b].drawdown.depth)}`).join('；') : 'QQQ、SPY 按同一天、同样本金买入对比'}。{annual}。
          {securityLabel} {count} 只，{themeCount} 个主题{holdings.some(r => r.cash && r.value) ? ' + 现金' : ''}。
          {reserveLabel ? `可用现金按当前市值计算，已扣除${reserveLabel}预留。` : ''}
        </p>
      </details>
    </section>
  )
}
