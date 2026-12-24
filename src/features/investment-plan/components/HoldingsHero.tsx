// 「我的持仓」顶部的深色重点块：当前市值、当日 / 累计盈亏、走势图、对比 QQQ / SPY、最大回撤、可用现金。
// 作者持仓的记录不满一年时，回撤数字没有意义，那一格换成「历史上最坏一次大跌重演约亏多少」，真实回撤移到「走势设置与口径」。
// 走势起点、纵轴写法和口径收在块下面的「走势设置与口径」里。只放算得出来的数字；没有行情或行情过期都写明。
import React from 'react'
import { ChevronRight } from 'lucide-react'
import { dayDiff, nyClock } from '../../combined-strategy/qqqRisk'
import type { OwnerMarks } from '../ownerMarks'
import { sumProfit, type Profit, type ProfitRow } from '../ownerProfit'
import { BENCHMARKS, type TrackingResult } from '../tracking'
import { OWNER_CAPITAL_USD } from '../ownerPortfolio'
import { pct, rfTone, usd } from './profitFormat'
import { hold } from '../../../utils/hold'
import { ownerWorstReplay } from './StressSection'

export type TrackingOk = Extract<TrackingResult, { state: 'ok' }>
export type ChartMode = 'usd' | 'index'

/** 报价距今超过这么多自然日就提示过期，与每日页同一条线 */
const STALE_DAYS = 5
const points = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)} 个百分点`
const signedUsd = (v: number): string => (Math.abs(v) < 0.5 ? '$0' : `${v > 0 ? '+' : ''}${usd(v)}`)

/** 一项盈亏：金额一行，涨跌幅放在标签里 */
function Gain({ label, amount, rate }: { label: string; amount: string; rate?: Pick<Profit, 'amount' | 'rate'> | null }) {
  return <>
    <span className="rf-sub">{label}</span>
    <strong>
      <b className={rfTone(rate?.amount)}>{amount}</b>
      {rate && <> <span className={'rf-pill ' + rfTone(rate.amount)}>{pct(rate.rate, 2)}</span></>}
    </strong>
  </>
}
const signed = (p: Profit | null): string => (p ? (p.amount > 0 ? '+' : '') + usd(p.amount, 2) : '—')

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
  const dailyLabel = age > 0 && marks ? marks.asOf.slice(0, 10) + ' 当日盈亏' : '当日盈亏'
  const warning = !marks ? null
    : !marks.hasMark ? '还没有建仓后的报价，市值按建仓价暂计。'
      : age > STALE_DAYS ? `报价停在 ${marks.asOf.slice(0, 10)}，距今 ${age} 天，可能已过期。` : null

  const [whole, cents] = usd(value, marks ? 2 : 0).split('.')
  const period = { amount: gain, rate: totalReturn }
  // 记录满一年（年化有值）才显示真实回撤；换过走势起点也按建仓以来算
  const days = marks?.hasMark ? new Set(marks.book.SPY?.dates).size : 0
  const young = !!marks && s?.portfolio.annualized == null
  const worst = young ? ownerWorstReplay() : null

  return (
    <section aria-labelledby="ip-overview-title" data-testid="ip-kpis" data-waiting={s ? undefined : 'true'}>
      <h2 id="ip-overview-title" className="ip-sr-only">我的持仓与收益</h2>
      <div className="rf-hero hf-hero">
        <div className="hf-hero__top" role="group" aria-label="持仓盈亏">
          <p className="rf-sub">当前市值 · {marks ? marks.label : `本金 ${usd(capital)}`}</p>
          <strong className="rf-hero__big">{whole}{cents && <small>.{cents}</small>}</strong>
          {warning && <p className="hf-hero__warn" role="status">{warning}</p>}
          <div className="hf-hero__gains hold-height" style={hold(116, 116)}>
            {marks ? <>
              <div className="rf-metric rf-metric--lg"><Gain label={dailyLabel} amount={signed(daily)} rate={daily} /></div>
              <div className="rf-metric rf-metric--lg" data-testid="ip-track-summary"><Gain label="累计盈亏" amount={signed(cumulative)} rate={cumulative} />
                {young && days > 0 && <p className="rf-sub" data-testid="ip-young">只记了 {days} 个交易日，看不出好坏</p>}
              </div>
            </> : (
              <div className="rf-metric rf-metric--lg" data-testid="ip-track-summary">
                <Gain label="累计收益" amount={signedUsd(gain)} rate={period} />
                <p className="rf-sub">{s ? `${annual} · 最大回撤 ${pct(s.portfolio.drawdown.depth)}` : '下一个收盘后开始计算'}</p>
              </div>
            )}
            {marks && start && (
              <div className="rf-metric rf-metric--lg" data-testid="ip-period-summary">
                <Gain label="区间盈亏" amount={s ? (gain > 0 ? '+' : '') + usd(gain, 2) : '—'} rate={s ? period : null} />
              </div>
            )}
          </div>
          {marks && <p className="rf-sub">
            当日：{!marks.hasMark ? '等待建仓后首次报价' : !daily ? '缺少昨收价' : marks.asOf.slice(0, 10) + (marks.entryDay ? ' 从建仓起算' : ' 较上一交易日收盘')} · 累计：自 {marks.start} 建仓以来
          </p>}
        </div>
        <div className="hf-hero__chart">{chart}</div>
        <div className="rf-hero__cells">
          {BENCHMARKS.map(b => (
            <div key={b} className="rf-metric">
              <span className="rf-sub">对比 {b}</span>
              <b>{s ? points(s.portfolio.totalReturn - s.bench[b].totalReturn) : '—'}</b>
            </div>
          ))}
          {young ? (
            <div className="rf-metric" data-testid="ip-worst">
              <span className="rf-sub">最坏一次大跌重演，约亏</span>
              {worst ? <>
                <b>{usd(Math.round(OWNER_CAPITAL_USD * -worst.mdd / 10000) * 100)} <span>（{pct(worst.mdd / 100)}）</span></b>
                <small className="rf-sub">按历史估算：{worst.label}，本金 {usd(OWNER_CAPITAL_USD)}</small>
              </> : <><b>—</b><small className="rf-sub">持仓调整过，等重算</small></>}
            </div>
          ) : (
            <div className="rf-metric">
              <span className="rf-sub">最大回撤</span>
              <b>{s ? pct(s.portfolio.drawdown.depth, 2) : '—'}</b>
            </div>
          )}
          <div className="rf-metric">
            <span className="rf-sub">{marks || reserveLabel ? '可用现金' : '现金占比'}</span>
            <b>{cashShare} · <span>{usd(availableCash, marks ? 2 : 0)}</span></b>
          </div>
        </div>
      </div>
      <details className="hf-settings">
        <summary className="summary-plain rf-link">走势设置与口径 <ChevronRight className="rf-chevron" aria-hidden="true" size={14} /></summary>
        <div className="rf-panel rf-panel--pad">
        {/* 建仓后还没有新收盘时起点只能是建仓日，先不显示选择器；自己选过起点的仍保留「回到建仓日」 */}
        {ok && (s || start) && (
          <div className="hf-settings__controls">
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
            {start && <button type="button" className="rf-link" onClick={() => onStart('')}>回到建仓日</button>}
            {s && (
              <div className="rf-seg" role="group" aria-label="纵轴">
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
        {young && s && <p className="rf-sub" data-testid="ip-real-drawdown">这段记录里，组合从最高点最多回落 {pct(s.portfolio.drawdown.depth, 2)}。时间太短，不代表以后只会跌这么多。</p>}
        <p className="rf-sub">
          {s ? BENCHMARKS.map(b => `${b} ${pct(s.bench[b].totalReturn, 2)}，回撤 ${pct(s.bench[b].drawdown.depth)}`).join('；') : 'QQQ、SPY 按同一天、同样本金买入对比'}。{annual}。
          {securityLabel} {count} 只，{themeCount} 个主题{holdings.some(r => r.cash && r.value) ? ' + 现金' : ''}。
          {reserveLabel ? `可用现金按当前市值计算，已扣除${reserveLabel}预留。` : ''}
        </p>
        </div>
      </details>
    </section>
  )
}
