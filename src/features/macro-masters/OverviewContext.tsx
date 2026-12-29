import React from 'react'
import { Badge } from '../../components/ui'
import type { CrossAssetView, RecessionView, RegimeView, ScenarioView } from './macroContext'
import { NYFED_SOURCE } from './macroContext'
import PlainFold from '../../components/PlainFold'
import { crossPlain, regimePlain, scenariosPlain } from './plain'

const DIAGNOSTIC_NOTE = '这一块只描述宏观背景，不给仓位；仓位只按上方的宏观攻守 v2.2。'

function Method({ title = '口径与局限', children }: { title?: string; children: React.ReactNode }): JSX.Element {
  return (
    <details className="mm-ctx__method">
      <summary className="summary-plain">{title}</summary>
      <div className="mm-ctx__method-body">{children}</div>
    </details>
  )
}

export function OverviewRegime({ regime, recession }: { regime: RegimeView; recession: RecessionView }): JSX.Element {
  return (
    <PlainFold id="mm-macro" half className="mm-ctx" title="经济和物价" plain={regimePlain(regime, recession)}>
      <p className="mm-overview__section-lead">{DIAGNOSTIC_NOTE}</p>

      <div className="mm-ctx__headline">
        <p className="mm-ctx__state">{regime.name}</p>
        <Badge tone="muted" className="mm-chip">美国</Badge>
      </div>
      <p className="mm-ctx__summary">{regime.summary}</p>
      <ul className="mm-ctx__list">
        <li>{regime.growth.text}。</li>
        <li>{regime.inflation.text}。</li>
        {regime.crossChecks.map(text => <li key={text}>{text}</li>)}
      </ul>

      <ul className="mm-ctx__quadrants" aria-label="四个象限通常对哪些资产有利">
        {regime.quadrants.map(q => (
          <li key={q.id} className={`mm-ctx__quadrant${q.active ? ' is-active' : ''}`} aria-current={q.active ? 'true' : undefined}>
            <p className="mm-ctx__quadrant-name">{q.name}<span>{q.when}</span></p>
            <p>{q.assets}</p>
          </li>
        ))}
      </ul>

      <Method>
        <p>{regime.rule}</p>
        <p>{regime.revision}</p>
        <p>本站还没有的数据：{regime.missing.join('；')}。</p>
      </Method>

      <h3 className="mm-ctx__subhead">衰退概率</h3>
      <div className="mm-ctx__pair">
        <div className="mm-ctx__card">
          <p className="mm-ctx__card-title">收益率曲线模型（12 个月后）</p>
          <p className="mm-ctx__big">{recession.probit ? `约 ${recession.probit.value.toFixed(1)}%` : '—'}</p>
          <p>{recession.probitText}</p>
          <p className="mm-overview__muted">
            模型输出，公式：Φ(−0.5333 − 0.6330 × 利差)。<a href={NYFED_SOURCE} target="_blank" rel="noopener noreferrer">纽约联储说明</a>
          </p>
        </div>
        <div className="mm-ctx__card">
          <p className="mm-ctx__card-title">萨姆规则（同期）</p>
          <p className="mm-ctx__big">{recession.sahm ? (recession.sahm.triggered ? '已触发' : '未触发') : '—'}</p>
          <p>{recession.sahmText}</p>
        </div>
      </div>
      <Method title="这两个模型会被什么扭曲">
        <ul className="mm-ctx__list">
          {recession.caveats.map(text => <li key={text}>{text}</li>)}
        </ul>
      </Method>
    </PlainFold>
  )
}

const SIGNAL_TONE: Record<CrossAssetView['rows'][number]['signal'], 'accent' | 'warm' | 'neutral' | 'muted'> = {
  'risk-on': 'accent', 'risk-off': 'warm', flat: 'neutral', unknown: 'muted',
}

export function OverviewCrossAsset({ cross }: { cross: CrossAssetView }): JSX.Element {
  return (
    <PlainFold id="mm-cross" half className="mm-ctx" title="其他市场怎么看" plain={crossPlain(cross)}>
      <p className="mm-overview__section-lead">
        {cross.cutoff ? `同一截止日 ${cross.cutoff}，对比一个月前（${cross.from}）。` : ''}{cross.summary}
      </p>
      {cross.rows.length > 0 && (
        <ul className="mm-ctx__rows" aria-label="跨资产一个月变化">
          {cross.rows.map(row => (
            <li key={row.key} className="mm-ctx__row">
              <span className="mm-ctx__row-name">{row.label}</span>
              <span className="mm-ctx__row-value">
                {row.end ? `${formatLevel(row.end[1])}` : '—'}
                <span className="mm-overview__muted">{row.start ? ` · 一月前 ${formatLevel(row.start[1])}` : ''}</span>
              </span>
              <span className="mm-ctx__row-change">{row.changeText}</span>
              <span className="mm-ctx__row-signal">
                <Badge tone={SIGNAL_TONE[row.signal]} className="mm-chip">{row.signal === 'unknown' ? '缺数据' : row.reading}</Badge>
              </span>
              {row.caveat && <span className="mm-ctx__row-note">{row.caveat}</span>}
            </li>
          ))}
        </ul>
      )}
      <Method>
        <ul className="mm-ctx__list">
          {cross.notes.map(text => <li key={text}>{text}</li>)}
          <li>持平线：标普 500 ±1%、高收益债利差 ±10 个基点、10 年美债 ±5 个基点、美元指数 ±0.5%、铜金比 ±2%、WTI ±3%。截止日两侧各允许 4 天的观测缺口，配不上的记缺数据。</li>
        </ul>
      </Method>
    </PlainFold>
  )
}

function formatLevel(value: number): string {
  if (value !== 0 && Math.abs(value) < 0.01) return value.toPrecision(3)
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value)
}

export function OverviewScenarios({ scenarios }: { scenarios: ScenarioView[] }): JSX.Element {
  return (
    <PlainFold id="mm-scen" className="mm-ctx" title="接下来的三种可能" plain={scenariosPlain(scenarios)}>
      <p className="mm-overview__section-lead">
        不给概率。观察线是本站设定的，不是检验过的规则；同一读数可以同时支持一种情景、否定另一种。
      </p>
      <div className="mm-ctx__scenarios">
        {scenarios.map(scenario => {
          const yes = scenario.checks.filter(c => c.holds === true)
          const no = scenario.checks.filter(c => c.holds === false)
          const unknown = scenario.checks.filter(c => c.holds === null)
          return (
            <article key={scenario.id} className="mm-ctx__scenario" aria-labelledby={`mm-scen-${scenario.id}`}>
              <h3 id={`mm-scen-${scenario.id}`}>
                {scenario.name}
                <span className="mm-ctx__count">{`${yes.length} / ${scenario.checks.length} 项符合`}</span>
              </h3>
              <p className="mm-overview__muted">{scenario.meaning}</p>
              <p className="mm-ctx__scen-label">符合的读数</p>
              {yes.length ? <ul className="mm-ctx__list">{yes.map(c => <li key={c.text}>{c.text}</li>)}</ul> : <p className="mm-overview__muted">暂无</p>}
              <p className="mm-ctx__scen-label">不符合的读数</p>
              {no.length ? <ul className="mm-ctx__list">{no.map(c => <li key={c.text}>{c.text}</li>)}</ul> : <p className="mm-overview__muted">暂无</p>}
              {unknown.length > 0 && (
                <>
                  <p className="mm-ctx__scen-label">缺数据</p>
                  <ul className="mm-ctx__list">{unknown.map(c => <li key={c.text}>{c.text}</li>)}</ul>
                </>
              )}
              <p className="mm-ctx__scen-flip"><strong>什么会推翻：</strong>{scenario.invalidation}</p>
            </article>
          )
        })}
      </div>
    </PlainFold>
  )
}
