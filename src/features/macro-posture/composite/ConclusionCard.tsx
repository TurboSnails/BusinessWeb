import React, { useState } from 'react'
import { Details } from '../../../components/ui/Details'
import { Link } from 'react-router-dom'
import { useCombinedStrategy } from '../../combined-strategy/load'
import { awaitingOfficial, confirmedOfficialMonth } from '../../combined-strategy/freshness'
import { resolveExecutable, tierLabel as officialLabel } from '../../combined-strategy/labels'
import {
  CONFIDENCE_LABEL,
  DRIVER_LABEL,
  TIER_ORDER_DEFENSE_LEFT,
  formatNum2,
  formatSharePct,
} from './labels'
import type { CompositeFile, TierId } from './types'
import {
  RECOMMENDED_CAP_TEXT,
  RECOMMENDED_EQUITY_CAP,
  useEquityCapInput,
} from './useEquityCapInput'
import { capWhyText } from './capComparison'
import CapComparisonTable from './CapComparisonTable'
import PlainCard from '../../../components/PlainCard'
import { monthEndOutlook } from '../../invest-desk/decisionMonthEnd'
import { plainPosture, plainRows } from './plain'

export { RECOMMENDED_EQUITY_CAP, readEquityCap, writeEquityCap } from './useEquityCapInput'

function tierLabel(tiers: CompositeFile['tiers'], id: TierId | null | undefined): string {
  if (!id) return '证据不足'
  return tiers.find(t => t.id === id)?.label ?? '—'
}

function activeOfficial(strategy: ReturnType<typeof useCombinedStrategy>, now: Date) {
  if (strategy.status !== 'ready' || strategy.freshness?.stale || strategy.freshness?.partial) return null
  const { official } = strategy.data.current
  if (!official?.tier || !confirmedOfficialMonth(official, now, strategy.data.generatedAt)) return null
  return official
}

function OfficialPosition({ cap, strategy, official }: {
  cap: number
  strategy: ReturnType<typeof useCombinedStrategy>
  official: ReturnType<typeof activeOfficial>
}): JSX.Element {
  const current = strategy.status === 'ready' ? strategy.data.current : null
  const position = current && resolveExecutable({ ...current, cap })
  const holdShare = position?.holdShare
  const ready = official && position && position.kind !== 'fallback' && holdShare != null
  return (
    <aside className="mp-position" data-tier={ready ? official.tier : 'none'} data-testid="verdict-bar" aria-label="本站当前结论">
      <div className="mp-position__head">
        <strong>美股仓位 · 月末正式档</strong>
        <Link to="/invest/strategy">综合策略 →</Link>
      </div>
      {ready ? (
        <>
          <div className="mp-position__value" aria-live="polite">
            <b>{Math.round(cap * holdShare)}%</b>
            {officialLabel(official.tier)}
          </div>
          <p>{official.month} 月末定档 · {position.kind === 'adjust' ? '本月换档' : '本月维持正式档'}</p>
          <Details foldId="how-to" className="mp-expand">
            <summary>执行说明与风险预算</summary>
            <p data-testid="verdict-bar-equity">{position.text}</p>
            <p>主动额度与备用金按<Link to="/monitor?tab=method">风险预算阶段</Link>执行。</p>
          </Details>
        </>
      ) : (
        <p role="status">{strategy.status === 'loading' ? '正在读取正式档…' :
          strategy.status === 'error' ? '正式档读取失败。' : '正式档待更新，暂不显示执行仓位。'}
          {strategy.status !== 'loading' && <button type="button" onClick={strategy.retry}>重试</button>}
        </p>
      )}
    </aside>
  )
}

function TierStrip({ tiers, current, cap }: {
  tiers: CompositeFile['tiers']
  current: TierId | null
  cap: number
}): JSX.Element {
  const [preview, setPreview] = useState<TierId | null>(null)
  const byId = new Map(tiers.map(t => [t.id, t]))
  const selected = preview && byId.get(preview)
  return (
    <div className="mp-simulator">
      <h3>档位试算 <small>按上限 {cap}% 换算 · 点选查看配置，不改变正式档</small></h3>
      <ol className="mp-tier-strip" aria-label="风险档位，防守在左、进攻在右">
        {TIER_ORDER_DEFENSE_LEFT.map(id => {
          const tier = byId.get(id)
          if (!tier) return null
          return (
            <li key={id} data-tier={id} aria-current={id === current ? 'true' : undefined}>
              <button type="button" aria-expanded={preview === id}
                onClick={() => setPreview(preview === id ? null : id)}>
                <span>{tier.label}</span>
                <b>{Math.round(cap * tier.equityShare)}%</b>
                {current === id && <small>预估</small>}
              </button>
            </li>
          )
        })}
      </ol>
      {selected && (
        <div className="mp-preview" data-tier={selected.id} role="status">
          <strong>{selected.label} · 上限的 {formatSharePct(selected.equityShare)}</strong>　{selected.meaning}
          {selected.actions?.length ? <ul>{selected.actions.map(action => <li key={action}>{action}</li>)}</ul> : null}
        </div>
      )}
    </div>
  )
}

/** 股票上限输入；与综合策略页共用同一本地存储键。 */
function EquityCapInput({ input }: { input: ReturnType<typeof useEquityCapInput> }): JSX.Element {
  const {
    fieldId,
    errorId,
    describedBy,
    draft,
    error,
    correction,
    isRecommended,
    invalid,
    onChange,
    onBlur,
    onKeyDown,
    reset,
  } = input
  return (
    <div className="mp-equity-cap" data-testid="mp-equity-cap">
      <label htmlFor={fieldId} className="mp-equity-cap__label">
        你的股票仓位上限
      </label>
      <span className="mp-equity-cap__field">
        <input
          id={fieldId}
          type="text"
          inputMode="decimal"
          value={draft}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={e => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
        />
        <span aria-hidden="true">%</span>
      </span>
      {isRecommended ? null : (
        <button type="button" className="mp-equity-cap__reset" onClick={reset}>
          改回 {RECOMMENDED_EQUITY_CAP}%
        </button>
      )}
      {(error || correction) && (
        <p id={errorId} className="mp-equity-cap__feedback" role="status" data-testid="mp-equity-cap-feedback">
          {error || correction}
        </p>
      )}
      <Details foldId="cap" className="mp-expand mp-cap-details">
        <summary>上限说明与回测对照</summary>
        <p className="mp-equity-cap__def">「上限」就是你计划里的股票目标权重。</p>
        <p className="mp-equity-cap__def" data-testid="mp-equity-cap-recommend">
          {isRecommended ? '这是建议值' : `建议 ${RECOMMENDED_EQUITY_CAP}%`}：{RECOMMENDED_CAP_TEXT}（每月按美股资金的当前总值算），档位以外的部分放现金或短期国债。{capWhyText()}自己设过上限的，按你自己的值换算。
          {' '}<Link to="/invest/strategy/spec">依据</Link>
        </p>
        <CapComparisonTable />
      </Details>
    </div>
  )
}

function SnapshotPanels({ data, onExplain }: { data: CompositeFile; onExplain: () => void }): JSX.Element {
  const { current, tiers } = data
  const { warnings, regime, tactical, confidence } = current
  const { counts } = confidence
  const active = current.breakers.filter(b => b.active)
  const trend = tactical.mtd?.below ?? tactical.below
  const missing = data.outer.filter(item => item.grade === 'B' && item.status === 'na').length

  return (
    <div className="mp-snapshot" data-testid="mp-snapshot">
      <a href="#mp-pillars" data-tier={regime.tier ?? 'none'}>
        <span>宏观底子</span>
        <strong data-testid="mp-snap-regime">{tierLabel(tiers, regime.tier)} {formatNum2(regime.score, { signed: true })}</strong>
        <small data-testid="mp-snap-pillar-scores">
          {current.pillars.map(p => p.title + ' ' + formatNum2(p.score, { signed: true })).join(' · ')}
        </small>
      </a>
      <a href="#mp-tactical" data-tone={active.length ? 'risk' : trend == null ? 'unknown' : trend ? 'watch' : 'good'}>
        <span>趋势与熔断</span>
        <strong>{active.length ? active.length + ' 项熔断生效' : trend == null ? '趋势读数不足' :
          (tactical.mtd ? '月内' : '月末') + (trend ? '低于均线' : '未跌破均线')}</strong>
        <small>{active.length ? active.map(b => b.label).join('、') :
          tactical.mtd ? '对比 10 个月均线，月末确认。' : tactical.display}</small>
      </a>
      <a href="#mp-outer" data-tone={!warnings || !warnings.total ? 'unknown' : warnings.on ? 'watch' : missing ? 'unknown' : 'good'}>
        <span>短线压力</span>
        {warnings ? (
          <div data-testid="mp-snap-warnings">
            <strong>预警亮灯 {warnings.on}/{warnings.total}</strong>
            <small>{warnings.names?.join('、') || '预警只影响置信度'}{missing > 0 && ' · ' + missing + ' 项缺数据'}</small>
          </div>
        ) : <strong>暂无预警读数</strong>}
      </a>
      <a href="#mp-rationale" onClick={onExplain}
        data-tone={confidence.level === 'low' ? 'watch' : confidence.level === 'high' ? 'good' : 'info'}>
        <span>判断依据</span>
        <div data-testid="mp-confidence">
          <strong>置信度{CONFIDENCE_LABEL[confidence.level]}</strong>
          <small>
            {counts && `支柱 ${counts.positive} 正 · ${counts.neutral} 中性 · ${counts.negative} 负 · `}
            {DRIVER_LABEL[current.driver]}驱动
          </small>
        </div>
      </a>
    </div>
  )
}

function DataDates({
  dates,
  asOf,
  generatedAt,
}: {
  dates: CompositeFile['current']['dates'] | undefined
  asOf: string
  generatedAt?: string
}): JSX.Element {
  const rows = Array.isArray(dates) ? dates : []
  return (
    <div className="mp-conclusion__meta" data-testid="mp-data-dates">
      {rows.length > 0 ? (
        <ul className="mp-conclusion__dates">
          {rows.map(row => (
            <li key={`${row.label}-${row.date}`}>
              {row.label}
              {' '}
              {row.date}
            </li>
          ))}
        </ul>
      ) : (
        <p>数据截至 {asOf}</p>
      )}
      {generatedAt ? (
        <p className="mp-conclusion__generated">
          生成于 {generatedAt.replace('T', ' ').replace(/\.\d+Z$/, ' UTC')}
        </p>
      ) : null}
    </div>
  )
}

export default function ConclusionCard({ data }: { data: CompositeFile }): JSX.Element {
  const { current, tiers, generatedAt } = data
  const tier = current.final.tier
  const tierMeta = tier ? tiers.find(t => t.id === tier) : undefined
  const share = formatSharePct(current.final.equityShare)
  const insufficient = tier == null
  const missingNotes = current.confidence.notes.length
    ? current.confidence.notes
    : current.pillars.filter(p => p.score == null).map(p => `${p.title}缺可用组件`)
  const explanation = React.useRef<HTMLDetailsElement>(null)
  const capInput = useEquityCapInput()
  const strategy = useCombinedStrategy()
  const now = new Date()
  const official = activeOfficial(strategy, now)
  const lastTier = official?.tier
  const executable = official && strategy.status === 'ready' ? resolveExecutable({ ...strategy.data.current, cap: capInput.cap }) : null
  const holdShare = executable && executable.kind !== 'fallback' ? executable.holdShare : null
  const plain = plainPosture(holdShare == null ? null : Math.round(capInput.cap * holdShare), executable?.kind === 'adjust',
    official ? monthEndOutlook(data, official.tier, now) : null, capInput.cap,
    strategy.status === 'ready' ? awaitingOfficial(strategy.data.current.official, now, strategy.data.generatedAt)?.ready : null)
  const implied = current.final.equityShare == null || !share ? null : Math.round(capInput.cap * current.final.equityShare)

  return (
    <section className="mp-conclusion" id="mp-conclusion" aria-labelledby="mp-conclusion-title">
      <h2 id="mp-conclusion-title" className="visually-hidden">结论</h2>
      <PlainCard testId="mp-plain" rows={plainRows(data)}
        title={strategy.status === 'loading' ? '正在读这个月的股票比例…' : plain.title} action={strategy.status === 'loading' ? '稍等一下。' : plain.action}
        note={<>这个比例只管「按月调整」的那部分钱，个股和一直拿着的标普不动。<Link to="/invest/my-rules#ip-owner-plan-title">看整笔钱怎么分</Link></>} />
      <div className="mp-pair">
        <OfficialPosition official={official} strategy={strategy} cap={capInput.cap} />
        <article className="mp-position mp-position--estimate" data-tier={tier ?? 'none'}>
          <div className="mp-position__head">
            <strong>按今天已有数据算</strong>
            <span>仅供观察</span>
          </div>
          <div className="mp-position__value" aria-live="polite">
            <b id={capInput.hintId} data-testid="mp-equity-cap-implied">
              {implied == null ? '暂不换算仓位' : <><span className="visually-hidden">现在约 </span>{implied}%</>}
            </b>
            <span data-testid="mp-tier-name">{tierMeta?.label ?? '证据不足'}</span>
          </div>
          {tier && lastTier && lastTier !== tier && (
            <p className="mp-conclusion__pending" data-testid="mp-tier-pending">
              待月末确认（上月末正式档：{tierLabel(tiers, lastTier)}）
            </p>
          )}
          <p data-testid="mp-estimate-note">
            {share && <span data-testid="mp-share">上限的 {share} · </span>}正式定档在月末
          </p>
          <p data-testid="mp-estimate-trend-note">这个数没算月底均线那一条。</p>
          {tierMeta?.actions?.length ? (
            <Details foldId="tier-plan" className="mp-expand" data-testid="mp-tier-actions">
              <summary>这一档怎么配</summary>
              <ul>{tierMeta.actions.map(action => <li key={action}>{action}</li>)}</ul>
              <p>仅表示组合结构倾向，不是个股建议。</p>
            </Details>
          ) : null}
        </article>
      </div>
      <SnapshotPanels data={data} onExplain={() => {
        if (explanation.current) explanation.current.open = true
      }} />
      {insufficient && missingNotes.length > 0 && (
        <div className="mp-conclusion__missing" role="status" data-testid="mp-insufficient">
          <p>证据不足，缺这些：</p>
          <ul>
            {missingNotes.map(note => <li key={note}>{note}</li>)}
          </ul>
        </div>
      )}
      <Details foldId="rationale" className="mp-expand mp-rationale" id="mp-rationale" ref={explanation}>
        <summary>判断依据、置信度与数据日期</summary>
        <p className="mp-conclusion__headline">{current.headline}</p>
        {current.confidence.notes.length > 0 && (
          <p data-testid="mp-confidence-notes">{current.confidence.notes.join('；')}</p>
        )}
        <ul className="mp-conclusion__reasons">
          {current.reasons.map(reason => <li key={reason}>{reason}</li>)}
        </ul>
        <DataDates dates={current.dates} asOf={current.asOf} generatedAt={generatedAt} />
      </Details>
      <EquityCapInput input={capInput} />
      <TierStrip tiers={tiers} current={tier} cap={capInput.cap} />
      <aside className="mp-distance" aria-labelledby="mp-distance-title">
        <h3 id="mp-distance-title">距离改判</h3>
        {current.distance.up ? (
          <p className="mp-distance__up" data-testid="mp-distance-up"><strong>↑ 升一档</strong>　{current.distance.up.text}</p>
        ) : (
          <p className="mp-muted">升一档：暂无</p>
        )}
        {current.distance.down ? (
          <p className="mp-distance__down" data-testid="mp-distance-down"><strong>↓ 降一档</strong>　{current.distance.down.text}</p>
        ) : (
          <p className="mp-muted">降一档：暂无</p>
        )}
        {current.distance.tactical ? (
          <p data-testid="mp-distance-tactical"><span data-testid="mp-snap-tactical-distance">{current.distance.tactical}</span></p>
        ) : current.tactical.mtd && <p data-testid="mp-snap-mtd">{current.tactical.mtd.display}</p>}
        {current.distance.nearest.length > 0 && (
          <ul className="mp-distance__nearest" data-testid="mp-distance-nearest">
            {current.distance.nearest.slice(0, 3).map(item => (
              <li key={item.componentId}>{item.text}</li>
            ))}
          </ul>
        )}
      </aside>
    </section>
  )
}
