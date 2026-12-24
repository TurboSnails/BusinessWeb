// 市场雷达 · A股 / 港股：牛熊周期面板六维读数的雷达式展示。只展示、未经检验，不改变仓位。
import React, { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SIGNAL_LABEL, type Signal } from '../../market-cycle/engine'
import { LoadError, Segmented } from '../../../components/ui'
import type { RadarState } from '../load'
import type { RadarIndicator } from '../types'
import { visibleText } from '../labels'
import { localObservations, useCycleInputs } from './load'
import { AH_INDEXES, beijingToday, buildIndexView, indexLabel, type AhDimensionRow, type AhIndex, type AhIndexView, type AhRadarMarket, type CycleInputs } from './model'
import '../../market-cycle/market-cycle.css'

export const AH_DISPLAY_ONLY_LABEL = '只展示、未经检验，不改变仓位'

const MARKET_NAME: Record<AhRadarMarket, string> = { cn: 'A股', hk: '港股' }
const GAP_ID: Record<AhRadarMarket, string> = { cn: 'sseGap', hk: 'hsiGap' }
const CYCLE_MARKET: Record<AhRadarMarket, AhIndex> = { cn: 'csi300', hk: 'hsi' }

function parseIndex(market: AhRadarMarket, raw: string | null): AhIndex {
  const options = AH_INDEXES[market]
  return options.find(id => id === raw) ?? options[0]
}

export function AhNotice({ market }: { market: AhRadarMarket }): JSX.Element {
  const name = MARKET_NAME[market]
  return (
    <div className="mr-ah__notice" role="note" data-testid="mr-ah-notice">
      <p className="mr-ah__notice-label" data-testid="mr-ah-label">{AH_DISPLAY_ONLY_LABEL}</p>
      <details className="mr-explain">
        <summary>六维读数的适用范围</summary>
        <p>{`美股雷达的档位来自事先定好、做过历史检验的规则；${name}这里的六维读数借自牛熊周期面板，没有检验过能不能预测涨跌。已做过的检验（L-035）发现，恒生、上证相对 200 日线的偏离没有预测力。`}</p>
      </details>
      <p>
        {name}仓位参考看宏观攻守页的 L-117 读数：
        <Link to={`/invest/macro-posture?market=${market}`}>宏观攻守 · {name}</Link>
        。完整面板（图表、手动补录、复盘）在
        <Link to={`/monitor?tab=market-cycle&market=${CYCLE_MARKET[market]}`}>牛熊周期面板</Link>。
      </p>
    </div>
  )
}

function DimensionCard({ row }: { row: AhDimensionRow }): JSX.Element {
  return (
    <li className="mr-ah__card" data-tone={row.signal} data-testid={`mr-ah-dim-${row.id}`}>
      <div className="mr-ah__card-head">
        <h4 className="mr-ah__card-title">
          {row.short}
          <span className="mr-ah__card-name">{row.name}</span>
        </h4>
        <span className={`cycle-signal cycle-signal--${row.signal}`} data-testid={`mr-ah-vote-${row.id}`}>{row.vote}</span>
      </div>
      <p className="mr-ah__headline">{visibleText(row.headline)}</p>
      <p className="mr-ah__meta">
        <span>{row.observed ? `观测日 ${row.observed}` : '暂无有效观测日'}</span>
        {row.source ? <a href={row.source} target="_blank" rel="noreferrer">公开来源</a> : null}
      </p>
      <details className="mr-ah__more">
        <summary>判定规则与数据来源</summary>
        <p>判定规则：{row.rule}</p>
        {row.detail ? <p>{visibleText(row.detail)}</p> : null}
        <div className="mr-ah__coverage" data-testid={`mr-ah-coverage-${row.id}`}>
          <p className="mr-ah__coverage-title">数据从哪天开始有</p>
          <ul>
            {row.coverage.map(c => (
              <li key={c.label}>
                <span className="mr-ah__coverage-label">{c.label}：</span>
                <span className="mr-ah__coverage-since">{c.since ? `${c.since} 起` : '没读到'}</span>
                {c.recent ? <span className="mr-ah__tag">历史很短</span> : null}
                <span className="mr-ah__coverage-note">{c.note}</span>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </li>
  )
}

const signals: Signal[] = ['risk', 'positive', 'bottom', 'neutral', 'missing']
const stateTone: Record<string, string> = {
  趋势防守: 'risk', 顶部风险候选: 'risk', 信号分歧: 'warm', 等待证据: 'missing',
  底部候选: 'bottom', 右侧修复候选: 'positive', 趋势持有观察: 'positive', 震荡观察: 'neutral',
}

const PLAIN_STATE: Record<string, string> = {
  趋势防守: '走势偏弱', 顶部风险候选: '可能快到顶了', 信号分歧: '有好有坏，看不清', 等待证据: '数据不够，先不下结论',
  底部候选: '可能快到底了', 右侧修复候选: '可能开始回升', 趋势持有观察: '走势不错', 震荡观察: '没有明显方向',
}

export function IndexBlock({ view }: { view: AhIndexView }): JSX.Element {
  const [filter, setFilter] = useState<Signal | null>(null)
  const rows = view.rows.filter(row => !filter || row.signal === filter)
  const total = view.rows.reduce((n, r) => n + r.coverage.length, 0)
  return (
    <section className="mr-ah__index" aria-labelledby={`mr-ah-title-${view.market}`} data-testid={`mr-ah-index-${view.market}`}>
      <h2 id={`mr-ah-title-${view.market}`}>{view.label} · 六维读数</h2>
      <div className="mr-ah__summary" data-tone={stateTone[view.state]} data-testid="mr-ah-summary">
        <p className="mr-muted">{view.latest ? `证据最新至 ${view.latest}` : '尚无有效证据日期'}</p>
        {PLAIN_STATE[view.state] && <p className="mr-ah__plain"><strong>{view.label}现在{PLAIN_STATE[view.state]}</strong>不用跟着它买卖：它能不能猜中涨跌，还没检验过。</p>}
        <h3 className="mr-ah__state" data-testid="mr-ah-state">观察状态：{view.state}</h3>
        <p className="mr-ah__state-rule">{view.stateRule}</p>
        <div className="mr-ah__counts" role="group" aria-label="按信号筛选维度">
          <button type="button" data-tone="neutral" aria-pressed={!filter} onClick={() => setFilter(null)}>
            全部维度 <b>{view.rows.length}</b>
          </button>
          {signals.map(signal => {
            const count = view.rows.filter(row => row.signal === signal).length
            return (
              <button type="button" key={signal} data-tone={signal} disabled={!count}
                aria-pressed={filter === signal} onClick={() => setFilter(filter === signal ? null : signal)}>
                {SIGNAL_LABEL[signal]} <b>{count}</b>
              </button>
            )
          })}
        </div>
        {view.recentCount > 0 ? (
          <p className="mr-ah__short" data-testid="mr-ah-short">
            {total} 条数据中有 {view.recentCount} 条自 2025 年起才有本站记录，历史较短。
          </p>
        ) : null}
      </div>
      <ul className="mr-ah__dims">
        {rows.map(row => <DimensionCard key={row.id} row={row} />)}
      </ul>
    </section>
  )
}

function GapBlock({ market, radar }: { market: AhRadarMarket; radar: RadarState }): JSX.Element | null {
  const id = GAP_ID[market]
  if (radar.status === 'loading') return <p className="mr-status" role="status">200 日线读数加载中…</p>
  if (radar.status === 'error') return <p className="mr-muted">200 日线读数暂时取不到。</p>
  const ind: RadarIndicator | undefined = radar.data.indicators.find(i => i.id === id)
  if (!ind) return null
  return (
    <section className="mr-ah__gap" aria-labelledby={`mr-ah-gap-${id}`} data-testid={`mr-ah-gap-${id}`}>
      <h3 id={`mr-ah-gap-${id}`} className="mr-subhead">{ind.label}</h3>
      <p className="mr-ah__headline">
        {visibleText(ind.valueText)}
        {ind.observedOn ? <span className="mr-ah__gap-date">（{ind.observedOn}）</span> : null}
      </p>
      <p>{visibleText(ind.display)}</p>
      <p className="mr-muted">
        {ind.percentile != null && ind.percentileSince
          ? `${ind.percentileSince.slice(0, 4)} 年以来按周排位：第 ${Math.round(ind.percentile)} 百分位（越低越冷）。`
          : ''}
        来自美股雷达的「只展示」行，不计分；检验（L-035）发现它没有预测力。
      </p>
    </section>
  )
}

function ReadyBlock({ index, inputs }: { index: AhIndex; inputs: CycleInputs }): JSX.Element {
  const view = useMemo(() => buildIndexView(index, inputs, beijingToday(), localObservations(index)), [index, inputs])
  return (
    <>
      {inputs.failed.length > 0 ? (
        <p className="mr-muted" role="alert">部分数据没读到（{inputs.failed.join('、')}），对应维度按数据不足处理。</p>
      ) : null}
      <IndexBlock key={index} view={view} />
    </>
  )
}

export default function AhRadarView({ market, radar }: { market: AhRadarMarket; radar: RadarState }): JSX.Element {
  const [params, setParams] = useSearchParams()
  const index = parseIndex(market, params.get('index'))
  const { retry, ...cycle } = useCycleInputs()
  const options = AH_INDEXES[market]
  const selectIndex = (next: AhIndex): void => {
    setParams(prev => {
      const copy = new URLSearchParams(prev)
      if (next === options[0]) copy.delete('index')
      else copy.set('index', next)
      return copy
    }, { replace: true })
  }

  return (
    <div className="mr-ah" data-testid={`mr-ah-${market}`}>
      {options.length > 1 ? (
        <div className="mr-ah__index-switch">
          <Segmented
            label="指数"
            items={options.map(id => ({ id, label: indexLabel(id).split(' · ')[1] ?? indexLabel(id) }))}
            value={index}
            onChange={selectIndex}
          />
        </div>
      ) : null}
      {cycle.status === 'loading' ? <p className="mr-status" role="status">{MARKET_NAME[market]}六维读数加载中…</p> : null}
      {cycle.status === 'error' ? (
        <LoadError testId="mr-ah-error" reason="牛熊周期数据现在拿不到。" detail={cycle.message} onRetry={retry} />
      ) : null}
      {cycle.status === 'ready' ? <ReadyBlock index={index} inputs={cycle.data} /> : null}
      <AhNotice market={market} />
      <GapBlock market={market} radar={radar} />
    </div>
  )
}
