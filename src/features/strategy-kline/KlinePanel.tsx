import React, { useEffect, useState } from 'react'
import EventsView from './EventsView'
import { KlineMissingError } from './loader'
import { CurrentText } from './Current'
import ReadingsView from './ReadingsView'
import { klineErrorText, loadKlineBars, loadKlineTrack } from './trackLoader'
import { NavChart } from './NavChart'
import { SEGMENT_LABEL, mergeBars, forwardStart, isRedUpCurrency, pct, reconcileProblem } from './model'
import TiersView from './TiersView'
import TimingView from './TimingView'
import type { BarSeries, KlineIndex, StrategySummary, StrategyTrack } from './types'
import './kline-panel.css'

type Entry = KlineIndex['ranks'][string]['entries'][number]
type State = { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'ready'; track: StrategyTrack; bars: BarSeries | null; barsError: unknown }

export const SKELETON_HEIGHT = 560

/** 展开面板（懒加载 chunk）：按条目拉策略轨迹和行情分片，再按视图类型画图 */
export default function KlinePanel({ rankId, entries, entryId, picked = true, onEntry }: {
  rankId: string; entries: Entry[]; entryId: string; picked?: boolean; onEntry: (id: string) => void
}): JSX.Element {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const entry = entries.find(e => e.entryId === entryId) ?? entries[0]

  useEffect(() => {
    if (!entry) return
    const ctl = new AbortController()
    setState({ status: 'loading' })
    loadKlineTrack(entry.entryId, ctl.signal).then(async track => {
      // 对账不通过不拉行情、不画图
      const wantsBars = !reconcileProblem(track.reconcile) && (track.view === 'timing' || track.view === 'events') && track.series.length > 0 && !!track.trades?.length
      let bars: BarSeries | null = null, barsError: unknown = null
      if (wantsBars) {
        try {
          const code = track.series[0].code
          const parts = await Promise.all(track.series.filter(x => x.code === code).map(x => loadKlineBars(x.seriesId, ctl.signal)))
          bars = mergeBars(parts, track.segments)
        } catch (e) { if (!ctl.signal.aborted) barsError = e }
      }
      // 默认条目没有行情（series 为空）且用户没选过：换成排在前面的第一个有 series 的条目
      if (!picked && track.series.length === 0 && entries.length > 1) {
        for (const e of entries) {
          if (e.entryId === entry.entryId) continue
          try { if ((await loadKlineTrack(e.entryId, ctl.signal)).series.length > 0) { if (!ctl.signal.aborted) onEntry(e.entryId); return } } catch { /* 试下一个 */ }
        }
      }
      if (!ctl.signal.aborted) setState({ status: 'ready', track, bars, barsError })
    }).catch(error => { if (!ctl.signal.aborted) setState({ status: 'error', error }) })
    return () => ctl.abort()
    // entries / picked / onEntry 随条目切换变化，不单独触发重载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, attempt])

  if (!entry) return <p className="skl-note" role="status">数据尚未生成</p>
  const tabs = entries.length > 1 ? (
    <>
      <div role="group" aria-label="选择写法或标的" className="skl-toolbar__group skl-entries skl-wide">
        {entries.map(e => <button key={e.entryId} type="button" aria-pressed={e.entryId === entry.entryId} onClick={() => onEntry(e.entryId)}>{e.label}</button>)}
      </div>
      <select className="skl-entries-select skl-narrow" aria-label="选择写法或标的" value={entry.entryId} onChange={e => onEntry(e.target.value)}>
        {entries.map(e => <option key={e.entryId} value={e.entryId}>{e.label}</option>)}
      </select>
    </>
  ) : null

  return (
    <div className="skl-panel" id={`kline-panel-${rankId}`} data-testid={`kline-panel-${rankId}`} data-skeleton={state.status === 'ready' ? undefined : ''}>
      {tabs}
      {state.status === 'loading' ? <p className="skl-note" role="status" data-testid="kline-loading">正在加载「{entry.label}」的买卖与仓位数据…</p> : null}
      {state.status === 'error' ? (
        <div role="alert" className="skl-banner" data-testid="kline-error">
          <p>{klineErrorText(state.error)}{state.error instanceof KlineMissingError ? '：这条策略的买卖与仓位图还没有生成，先看卡片上的文字数字。' : '，可重试；卡片上的文字数字不受影响。'}</p>
          <button type="button" onClick={() => setAttempt(n => n + 1)}>重试</button>
        </div>
      ) : null}
      {state.status === 'ready' ? <Body track={state.track} bars={state.bars} barsError={state.barsError} quick={entry.entryId === entries[0].entryId ? entries[0].summary : null} onRetry={() => setAttempt(n => n + 1)} /> : null}
    </div>
  )
}

function Body({ track, bars, barsError, quick, onRetry }: { track: StrategyTrack; bars: BarSeries | null; barsError: unknown; quick: StrategySummary | null; onRetry: () => void }): JSX.Element {
  const s = track.summary
  const problem = reconcileProblem(track.reconcile)
  const fwd = forwardStart(track.segments)
  // 排名卡级的「现在」以卡片速览为准；条目自己的末状态（研究窗口末等）只在与速览不同时单列
  const showEnd = !quick || quick.current !== s.current || (quick.currentAsOf ?? null) !== (s.currentAsOf ?? null)
  const readingsOnly = (track.view === 'timing' || track.view === 'events' || track.view === 'tiers') && !track.trades?.length && !track.tiers?.length
  const drawn = !problem && !readingsOnly && track.view === 'timing' && !!bars
  return (
    <>
      <section className="skl-summary" aria-label="结论" data-testid="kline-summary">
        {quick ? <p><b>本图口径：</b>{s.windowLabel}{s.tradeCount != null ? `；共 ${s.tradeCount} 笔${s.winCount != null ? `，赢 ${s.winCount} 笔` : ''}` : ''}（规则与结果见卡片上方速览）</p> : <p><b>规则：</b>{s.ruleText}</p>}
        {track.reconcile.mode === 'readings-only'
          ? <p><b>结果（{s.windowLabel}）：</b>前推只有读数，尚无收益。</p>
          : quick ? null : <p><b>结果（{s.windowLabel}）：</b>年化 {pct(s.strategy.cagr)}，最大回撤 {pct(s.strategy.mdd)}；{s.benchmark.label}年化 {pct(s.benchmark.cagr)}，最大回撤 {pct(s.benchmark.mdd)}。
            {s.tradeCount != null ? `共 ${s.tradeCount} 笔${s.winCount != null ? `，赢 ${s.winCount} 笔` : ''}。` : ''}</p>}
        {showEnd ? <p><b>本条目末状态：</b><CurrentText text={s.current} asOf={s.currentAsOf} /></p> : null}
        {s.caveat ? <p className="skl-caveat"><b>提醒：</b>{s.caveat}</p> : null}
        <p className="skl-note">{track.identity.study} · 写法 {track.identity.candidate} · 对照：{track.identity.benchmark}</p>
      </section>
      {problem ? (
        <div role="alert" className="skl-banner" data-testid="kline-reconcile-fail">
          <p>{problem}，核对完成前先以卡片文字数字为准，本条不画图。</p>
          <p className="skl-note">对账出处：{track.reconcile.ref}</p>
        </div>
      ) : (
        <>
          {!readingsOnly && track.view === 'timing' && track.nav ? <NavChart strategy={track.nav.strategy} benchmark={track.nav.benchmark} benchLabel={s.benchmark.label} segments={track.segments} title="策略与一直持有的净值对照" /> : null}
          {readingsOnly ? <ReadingsView track={track} /> : null}
          {!readingsOnly && track.view === 'timing' && bars ? <TimingView track={track} bars={bars} /> : null}
          {!readingsOnly && track.view === 'events' ? <EventsView track={track} bars={bars} /> : null}
          {!readingsOnly && track.view === 'tiers' ? <TiersView track={track} /> : null}
          {track.view === 'rotation' ? <p className="skl-banner" role="status" data-testid="kline-rotation">轮动与替代的持仓图放在第二批，先看卡片上的文字数字。</p> : null}
          {(track.view === 'timing' || track.view === 'events') && !readingsOnly && track.series.length > 0 && !bars ? (
            <div role="alert" className="skl-banner" data-testid="kline-bars-error">
              <p>行情分片{barsError ? klineErrorText(barsError) : '没有'}，买卖图暂时画不出来；上方的结论和净值对照不受影响。</p>
              <button type="button" onClick={onRetry}>重试</button>
            </div>
          ) : null}
        </>
      )}
      <footer className="skl-caption" data-testid="kline-caption">
        <p>
          <b>口径：</b>{bars ? `${bars.name}（${bars.code}），${bars.freq === 'D' ? '日线' : bars.freq === 'W' ? '周线' : '月线'}，复权：${ADJUST[bars.adjust]}，币种 ${bars.currency}${isRedUpCurrency(bars.currency) ? '，红涨绿跌' : '，绿涨红跌'}。` : ''}
          回撤与费用：{track.reconcile.basis}。{track.segments.map(g => `${SEGMENT_LABEL[g.kind]} ${g.from} 至 ${g.to ?? '今'}`).join('；')}。
          {fwd ? `${fwd} 起是前推，与前面的回测各自起算、不拼成一条净值。` : '目前没有前推记录。'}
        </p>
        {track.notes.length ? <ul>{track.notes.map(n => <li key={n}>{n}</li>)}</ul> : null}
        {bars ? <p>数据来源：{bars.source}{bars.frozen ? `；冻结输入 ${bars.frozen.file}（${bars.frozen.sha}）` : ''}。</p> : null}
        <p>历史信号不代表未来，不是买卖指令。{drawn ? <> 图表：<a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">TradingView Lightweight Charts™</a> Copyright (c) 2025 TradingView, Inc.（Apache-2.0）</> : null}</p>
      </footer>
    </>
  )
}

const ADJUST: Record<BarSeries['adjust'], string> = { none: '不复权（原价）', 'ratio-dividend': '分红比例复权', adjclose: '复权收盘价', tr: '全收益指数' }
