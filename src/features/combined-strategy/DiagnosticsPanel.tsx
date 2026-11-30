import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import type { CompositeFile } from '../macro-posture/composite/types'
import { stageFromSnapshot, type MacroSnapshot } from '../macro/indicators'
import type { Stage } from '../macro/stages'
import { loadDataJson } from '../../utils/dataJson'
import {
  marketCycleRow, radarRow, reconcileSummary, riskStageRow, sideOfTier, tenMonthRow, twoHundredDayRow,
  type DiagnosticRow,
} from './authority'
import { tierLabel } from './labels'
import type { CombinedStrategyFile } from './types'

export type ExtraDiagnostics = {
  cycle: { state: string | null; weekEnding: string | null } | null
  stage: Stage | null
}

/** 牛熊周期面板周报（标普 500）与风险预算阶段：两份文件较大，点开时才读取 */
export async function loadExtraDiagnostics(): Promise<ExtraDiagnostics> {
  const [report, snap] = await Promise.all([
    loadDataJson<{ records?: { weekEnding?: string; markets?: Record<string, { legacyState?: string }> }[] }>('market-cycle-report.json').catch(() => null),
    loadDataJson<MacroSnapshot>('macro-us.json').catch(() => null),
  ])
  const latest = report?.records?.[0] ?? null
  const spx = latest?.markets?.spx
  return {
    cycle: spx ? { state: spx.legacyState ?? null, weekEnding: latest?.weekEnding ?? null } : null,
    stage: snap ? stageFromSnapshot(snap).stage : null,
  }
}

function Row({ row }: { row: DiagnosticRow }): JSX.Element {
  return (
    <li className="cs-diag__row" data-testid={`cs-diag-${row.id}`} data-agreement={row.agreement}>
      <div className="cs-diag__head">
        <Link className="cs-diag__name" to={row.href}>{row.name}</Link>
        <span className={`cs-diag__label cs-diag__label--${row.agreement}`}>{row.label}</span>
      </div>
      <p className="cs-diag__reading">
        {row.reading}{row.asOf ? `（${row.asOf}）` : ''}
        <span className="cs-diag__where"> · {row.where}</span>
      </p>
      <p className="cs-diag__note">{row.note}</p>
    </li>
  )
}

/**
 * 主结论与诊断（TODO 5.2）：仓位只按综合策略；其他页面的攻守读数列在这里，标出一致或分歧。
 * 十个月均线、200 日线、市场雷达综合档直接从已加载的数据算；牛熊周期面板与风险预算阶段点开时读取。
 */
export default function DiagnosticsPanel({
  data,
  composite,
  loadExtra = loadExtraDiagnostics,
}: {
  data: CombinedStrategyFile
  composite: CompositeFile | null
  loadExtra?: () => Promise<ExtraDiagnostics>
}): JSX.Element {
  const [extra, setExtra] = useState<ExtraDiagnostics | null>(null)
  const [extraState, setExtraState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const estimatedTier = data.current.macroTier
  const primaryTier = data.current.official?.tier ?? estimatedTier
  const primary = sideOfTier(primaryTier)
  const awaitingOfficial = Boolean(data.current.official && estimatedTier && primaryTier !== estimatedTier)
  const spx200 = composite?.outer.find(item => item.id === 'spx200') ?? null
  const base: DiagnosticRow[] = [
    tenMonthRow(composite?.current.tactical ?? null),
    twoHundredDayRow(spx200, primary),
    radarRow(data.current.radarTier, primary),
  ]
  const more: DiagnosticRow[] = extra
    ? [marketCycleRow(extra.cycle, primary), riskStageRow(extra.stage, primary)]
    : []
  const rows = [...base, ...more]

  const onToggle = (event: React.SyntheticEvent<HTMLDetailsElement>): void => {
    if (!event.currentTarget.open || extraState !== 'idle') return
    setExtraState('loading')
    loadExtra().then(
      value => { setExtra(value); setExtraState('ready') },
      () => setExtraState('error'),
    )
  }

  return (
    <section className="cs-diag" id="cs-diagnostics" aria-labelledby="cs-diag-title">
      <h2 id="cs-diag-title">主结论与诊断</h2>
      <p className="cs-lead" data-testid="cs-diag-summary">{reconcileSummary(primaryTier, rows)}</p>
      <p className="cs-diag__primary" data-testid="cs-diag-primary">
        <strong>主结论</strong>综合策略 · {tierLabel(primaryTier)}（宏观攻守 v2.2 {data.current.official ? '最近月末正式档' : '当前档位'}，含十个月均线修正）。
        站内其他页面的攻守读数回答的问题或口径不同，一律是诊断。
      </p>
      {awaitingOfficial ? (
        <p className="cs-diag__pending" data-testid="cs-diag-pending">
          当前预估为{tierLabel(estimatedTier)}，待月末确认；现在仍按上月末正式档{tierLabel(primaryTier)}执行。
        </p>
      ) : null}
      <ul className="cs-diag__list" data-testid="cs-diag-list">
        {base.map(row => <Row key={row.id} row={row} />)}
      </ul>
      <details className="cs-diag__more" onToggle={onToggle} data-testid="cs-diag-more">
        <summary>牛熊周期面板与风险预算阶段（点开读取）</summary>
        {extraState === 'loading' ? <p className="cs-muted" role="status">正在读取…</p> : null}
        {extraState === 'error' ? <p className="cs-muted" role="status">这两项读数现在拿不到，请到对应页面查看。</p> : null}
        {more.length ? (
          <ul className="cs-diag__list">
            {more.map(row => <Row key={row.id} row={row} />)}
          </ul>
        ) : null}
      </details>
      <p className="cs-muted cs-diag__trend" data-testid="cs-diag-trend">
        标普趋势有三种定义：十个月均线（月均价，进入仓位）、20 周线（周收盘，牛熊周期面板）、200 日线（日收盘，宏观大师与外圈预警）。
        月中日线、周线常先变，按月规则不跟；定义登记在指标注册表，规则见<Link to="/invest/strategy/spec">说明书第十二章</Link>。
      </p>
    </section>
  )
}
