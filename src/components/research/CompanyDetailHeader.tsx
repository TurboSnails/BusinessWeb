import React, { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { Company, Market } from '../../data/companies'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import type { CompanyValuation } from '../../features/company-valuation/model'
import type { NoteOverride } from '../../data/noteOverrides'
import CandidateButton from '../CandidateButton'
import { ValuationRolesPanel } from './HeaderStatus'
import type { ValuationRole } from './valuationRoles'
import {
  noteSourceLabel,
  oneSetLabel,
  pickScenarioTriple,
  priceLabelAlign,
  researchSourceLabel,
  resolveHeaderScenarioBundle,
  sameModelSet,
  scenarioExtent,
  type ParsedScenario,
  type PriceLabelAlign,
  type ScenarioTriple,
} from './scenarioPrices'

export type CompanyDetailMetaDates = {
  /** 研究日期只取自定价日时为 pricing，标签改写「研究定价日」 */
  researchBasis?: 'research' | 'pricing'
  priceDate?: string
  checkedAt?: string
  scenarioAsOf?: string
  researchAsOf?: string
  /** 全页只有一套情景时写「研究日期」，不称「原研究」 */
  oneSet?: boolean
  priceAgeDays?: number
  priceAgeStale?: boolean
}

export type CompanyDetailHeaderProps = {
  market: Market
  name: string
  code: string
  sector: string
  batch: string
  region?: string
  theme?: string
  rating: string
  price?: number
  currency?: string
  scenarios?: { name: string; price: ScenarioPrice }[] | null
  scenRows?: [string, string, string, string][] | null
  valuation?: CompanyValuation
  marketRefresh?: Company['marketRefresh']
  /** 专题笔记覆盖：有评级时情景卡改用笔记，rating 应已是笔记评级 */
  note?: NoteOverride
  /** 公司库评级原文（与笔记评级不同时卡内披露） */
  companyRating?: string
  isCandidate: boolean
  onToggleCandidate: () => void
  candidateLink?: React.ReactNode
  valuationHref: string
  dcfHref: string
  notesHref: string
  earningsBadge?: React.ReactNode
  ratingTone?: string
  back: React.ReactNode
  metaDates?: CompanyDetailMetaDates
  /** 财报新旧提示（ReportFreshnessNotice） */
  freshnessNotice?: React.ReactNode
  /** 页面上几套估值各自的角色 */
  valuationRoles?: readonly ValuationRole[]
}

function fmtNum(n: number | undefined): string {
  if (n === undefined) return '未取得'
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function displayOf(parsed: ParsedScenario | undefined, fallback?: string): string {
  if (!parsed) return fallback ?? '未取得'
  return parsed.display || fallback || '未取得'
}

type Mark = {
  key: string
  label: string
  display: string
  parsed: ParsedScenario
  low?: number
  high?: number
}

function ScenarioBar({
  title,
  price,
  triple,
  currency,
  source,
  baseValue,
  sourceLabel,
}: {
  title: string
  price?: number
  triple: ScenarioTriple
  currency?: string
  source: string
  baseValue?: number
  sourceLabel?: string
}): JSX.Element {
  const railRef = useRef<HTMLDivElement>(null)

  const marks: Mark[] = [
    { key: 'bear', label: triple.bear?.label || '悲观', display: displayOf(triple.bear?.parsed, triple.bear?.display), parsed: triple.bear?.parsed ?? { kind: 'none', display: '未取得' } },
    { key: 'base', label: triple.base?.label || '基准', display: displayOf(triple.base?.parsed, triple.base?.display), parsed: triple.base?.parsed ?? { kind: 'none', display: '未取得' } },
    { key: 'bull', label: triple.bull?.label || '乐观', display: displayOf(triple.bull?.parsed, triple.bull?.display), parsed: triple.bull?.parsed ?? { kind: 'none', display: '未取得' } },
  ].map(m => {
    const ext = scenarioExtent(m.parsed)
    return ext ? { ...m, low: ext.low, high: ext.high } : m
  })

  const drawable = marks.filter((m): m is Mark & { low: number; high: number } => m.low !== undefined && m.high !== undefined)
  const vals = drawable.flatMap(d => [d.low, d.high])
  const minV = vals.length ? Math.min(...vals) : undefined
  const maxV = vals.length ? Math.max(...vals) : undefined
  const span = minV !== undefined && maxV !== undefined ? (maxV - minV || 1) : 1

  const pctOf = (v: number): number => {
    if (minV === undefined) return 0
    return ((v - minV) / span) * 100
  }

  let priceNote: string | undefined
  let priceLeft: string | undefined
  let priceAlign: PriceLabelAlign = 'center'
  // 综合估值三档叫「低/基准/高」，原研究叫「悲观/基准/乐观」：说法跟着本卡来源走
  const isValuation = source.startsWith('valuation')
  if (price !== undefined && minV !== undefined && maxV !== undefined) {
    if (price < minV) {
      priceLeft = 'calc(0% - 12px)'
      priceNote = isValuation ? '低于低档价' : '低于悲观价'
      priceAlign = 'start'
    } else if (price > maxV) {
      priceLeft = 'calc(100% + 12px)'
      priceNote = isValuation ? '高于高档价' : '高于乐观价'
      priceAlign = 'end'
    } else {
      const pct = pctOf(price)
      priceLeft = `${pct}%`
      priceAlign = priceLabelAlign(pct)
    }
  }

  useLayoutEffect(() => {
    const el = railRef.current
    if (!el) return
    const set = (name: string, value: string | undefined) => {
      if (value === undefined) el.style.removeProperty(name)
      else el.style.setProperty(name, value)
    }
    for (const m of drawable) {
      if (m.parsed.kind === 'range') {
        const left = pctOf(m.low)
        set(`--seg-${m.key}-left`, `${left}%`)
        set(`--seg-${m.key}-width`, `${Math.max(pctOf(m.high) - left, 0.5)}%`)
        set(`--tick-${m.key}`, undefined)
      } else {
        set(`--tick-${m.key}`, `${pctOf(m.low)}%`)
        set(`--seg-${m.key}-left`, undefined)
        set(`--seg-${m.key}-width`, undefined)
      }
    }
    set('--price-left', priceLeft)
  })

  const positionText = priceNote
    || (price !== undefined && baseValue !== undefined
      ? (price > baseValue ? '高于基准' : price < baseValue ? '低于基准' : '接近基准')
      : '位置未知')

  const aria = [
    `现价 ${price !== undefined ? fmtNum(price) : '未取得'}${currency ? ` ${currency}` : ''}`,
    ...marks.map(m => `${m.label} ${m.display}`),
    `现价${positionText}`,
    `来源 ${sourceLabel ?? source}`,
  ].join('；')

  return (
    <div
      className="cd-scenarios"
      role="img"
      aria-label={aria}
      data-source={source}
      data-base={baseValue !== undefined ? String(baseValue) : undefined}
    >
      <p className="cd-scenarios__title">
        {title}
        <span className="cd-scenarios__disc"> · 模型假设，不是目标价</span>
      </p>

      {drawable.length === 0 ? (
        <p className="cd-scenarios__empty">无可绘制数值，不绘制刻度；下方原文照显。</p>
      ) : (
        <div className="cd-scenarios__rail-wrap" ref={railRef}>
          {price !== undefined && priceLeft !== undefined && (
            <div className="cd-scenarios__price" data-align={priceAlign}>
              <span className="cd-scenarios__price-lab">现价 {fmtNum(price)}</span>
              <span className="cd-scenarios__price-dot" />
            </div>
          )}
          <div className="cd-scenarios__rail">
            {drawable.map(m => (
              m.parsed.kind === 'range' ? (
                <span key={m.key} className={`cd-scenarios__seg cd-scenarios__seg--${m.key}`} />
              ) : (
                <span key={m.key} className={`cd-scenarios__tick cd-scenarios__tick--${m.key}`} />
              )
            ))}
          </div>
        </div>
      )}

      {priceNote && (
        <p className="cd-scenarios__outside">现价 {fmtNum(price)} {priceNote}。</p>
      )}

      <ul className="cd-scenarios__grid">
        {marks.map(m => (
          <li key={m.key} className={`cd-scenarios__cell cd-scenarios__cell--${m.key}`}>
            <span className="cd-scenarios__name">{m.label}</span>
            <strong className="cd-scenarios__amt cd-num">{m.display}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function dateOnly(v?: string): string | undefined {
  if (!v) return undefined
  const m = v.match(/\d{4}-\d{2}-\d{2}/)
  return m?.[0]
}

function MetaLine({ meta }: { meta?: CompanyDetailMetaDates }): JSX.Element | null {
  if (!meta) return null
  const parts: string[] = []
  const priceDate = dateOnly(meta.priceDate)
  const checked = dateOnly(meta.checkedAt)
  const scenarioAsOf = dateOnly(meta.scenarioAsOf)
  const researchAsOf = dateOnly(meta.researchAsOf)
  if (priceDate) parts.push(`行情日期 ${priceDate}`)
  if (checked) parts.push(`核验日期 ${checked}`)
  if (scenarioAsOf && scenarioAsOf !== researchAsOf) parts.push(`情景依据日期 ${scenarioAsOf}`)
  if (meta.priceAgeDays !== undefined) {
    const age = meta.priceAgeDays === 0 ? '今天' : `${meta.priceAgeDays} 天前`
    parts.push(`价格锚点距今 ${age}`)
  }
  if (researchAsOf) parts.push(`${meta.researchBasis === 'pricing' ? '研究定价日' : meta.oneSet ? '研究日期' : '原研究日期'} ${researchAsOf}`)
  if (!parts.length) return null
  return (
    <p className={meta.priceAgeStale ? 'cd-meta-line is-stale' : 'cd-meta-line'} role="status">
      {parts.join(' · ')}
      {meta.priceAgeStale ? ' · 盈亏比与买入价按这个价格算，重新取价后再用' : ''}
    </p>
  )
}

export default function CompanyDetailHeader(props: CompanyDetailHeaderProps): JSX.Element {
  const {
    market, name, code, sector, batch, region, theme, rating,
    price, currency, scenarios, scenRows, valuation, marketRefresh, note, companyRating,
    isCandidate, onToggleCandidate, candidateLink,
    valuationHref, dcfHref, notesHref, earningsBadge, ratingTone,
    back, metaDates, freshnessNotice, valuationRoles = [],
  } = props

  const marketLabel = market === 'us' ? '标普500' : market === 'hk' ? '港股' : market === 'adr' ? '美股非标普' : market === 'ndx' ? '纳指100' : '沪深'
  const bundle = resolveHeaderScenarioBundle({
    valuation,
    marketRefresh,
    price,
    currency,
    scenarios,
    scenRows,
    researchAsOf: metaDates?.researchAsOf || metaDates?.scenarioAsOf,
    note,
    companyRating,
  })
  // 综合估值与研究情景三档相同时全页只有一套：同一个名称，不提示两套并存
  const oneSet = sameModelSet({ valuation, scenarios, scenRows, currency })
  const researchLabel = (oneSet ? oneSetLabel : researchSourceLabel)(metaDates?.researchAsOf || metaDates?.scenarioAsOf)
  const ratingLabel = note?.rating ? noteSourceLabel(note) : researchLabel
  const researchTriple = pickScenarioTriple(scenarios, scenRows, currency)
  const researchDrawable = [researchTriple.bear, researchTriple.base, researchTriple.bull].some(e => e && e.parsed.kind !== 'none')
  // 头部用综合估值、页面下方用原研究情景时，提示两套数并存（不合并、不改数值）。
  // 专题笔记给了情景价时页面下方也改用笔记三档（resolvePageScenarios，同一条件），只剩一套，不再提示；
  // 笔记不估值（卡内无三档）而下方仍有原研究情景时照旧提示。
  const noteDrivesPage = bundle.source === 'note' && !!bundle.triple.base
  const timing = bundle.source.startsWith('valuation') ? valuation?.value : undefined
  const otherModelNote = !(oneSet && bundle.source.startsWith('valuation')) && (bundle.source.startsWith('valuation') || (bundle.source === 'note' && !noteDrivesPage)) && researchDrawable
    ? `下方决策信号汇总、K 线图例与研究价位刻度用${researchLabel}，数值与本卡不同，两套各自保留。`
    : undefined
  const otherLine = otherModelNote && <p className="cd-meta-line cd-scenarios__other" data-research-source={researchLabel}>{otherModelNote}</p>
  const noteEmpty = bundle.source === 'note' && !bundle.triple.base

  return (
    <header className="cd-hero">
      <div className="cd-hero__nav">{back}</div>
      <h1 className="cd-hero__title rn-hero-title">{name}</h1>
      <p className="cd-hero__meta rn-hero-meta">
        {marketLabel} · {code} · {sector}{region ? ` · ${region}` : ''}{theme ? ` · ${theme}` : ''} · {batch}
      </p>

      <div className="cd-price-row">
        <div className="cd-price-row__main">
          <span className="cd-price-row__label">现价</span>
          <strong className="cd-price-row__value cd-num">
            {price !== undefined ? fmtNum(price) : '未取得'}
            {currency ? <span className="cd-price-row__ccy"> {currency}</span> : null}
          </strong>
        </div>
        <span className="rn-rating cd-rating" data-tone={ratingTone || 'gray'}>{rating}</span>
        <span className="cd-price-row__label cd-rating-src">评级依据：{ratingLabel}</span>
        {bundle.source !== 'valuation-unreliable' && (
          <span
            className="cd-premium"
            data-base={bundle.baseValue !== undefined ? String(bundle.baseValue) : undefined}
            data-source={bundle.source}
            title="现价相对本卡同一套基准情景价"
          >
            <span>{bundle.premiumLabel}</span>
            <span className="cd-price-row__ccy cd-premium__src">（{bundle.sourceLabel}）</span>
          </span>
        )}
      </div>

      {freshnessNotice}
      <ValuationRolesPanel roles={valuationRoles} footer={otherLine} />
      <MetaLine meta={metaDates && { ...metaDates, oneSet }} />
      {timing?.kind === 'future' && <p className="cd-meta-line">情景日期 {timing.date} · 未折现，价差不代表当前折价。</p>}
      {timing?.kind === 'undated' && <p className="cd-meta-line">兑现日未确定 · 仅展示参数变化对价格的影响，不参与现值判断。</p>}

      {bundle.source === 'valuation-unreliable' ? (
        <div
          className="cd-scenarios cd-scenarios--unreliable"
          data-source="valuation-unreliable"
          role="status"
        >
          <p className="cd-scenarios__title">
            {bundle.title}
            <span className="cd-scenarios__disc"> · 模型假设，不是目标价</span>
          </p>
          <p className="cd-scenarios__unreliable-body">
            {(bundle.unreliableReasons ?? []).map(r => r.short).join('；')
              || '估值输入待核'}
            {' · '}
            低 {displayOf(bundle.triple.bear?.parsed)}
            {' / '}
            基准 {displayOf(bundle.triple.base?.parsed)}
            {' / '}
            高 {displayOf(bundle.triple.bull?.parsed)}
            {' · '}
            <a className="rn-link" href="#company-valuation">查看推导</a>
          </p>
        </div>
      ) : noteEmpty ? (
        <div className="cd-scenarios" data-source="note" role="status">
          <p className="cd-scenarios__title">
            {bundle.title}
            <span className="cd-scenarios__disc"> · 模型假设，不是目标价</span>
          </p>
          <p className="cd-scenarios__empty">{note?.scope ?? '专题笔记不估值，不给情景价与买入价'}</p>
        </div>
      ) : (
        <ScenarioBar
          title={bundle.title}
          price={bundle.price}
          triple={bundle.triple}
          currency={bundle.currency}
          source={bundle.source}
          baseValue={bundle.baseValue}
          sourceLabel={bundle.sourceLabel}
        />
      )}

      {bundle.noteLines?.filter(line => !(noteEmpty && line === note?.scope)).map(line => (
        <p key={line} className="cd-meta-line cd-scenarios__note" data-note-source={bundle.source === 'note' ? 'note' : 'model'}>{line}</p>
      ))}

      {valuationRoles.length === 0 && otherLine}

      {earningsBadge && <div className="cd-earnings">{earningsBadge}</div>}

      <div className="cd-actions">
        {candidateLink ?? (
          <span className="cd-actions__primary">
            <CandidateButton on={isCandidate} onClick={onToggleCandidate} />
          </span>
        )}
        <Link to={valuationHref} className="tool-btn">建立估值模型</Link>
        <Link to={dcfHref} className="tool-btn">进入 DCF 估值</Link>
        <Link to={notesHref} className="tool-btn">研究笔记</Link>
      </div>
    </header>
  )
}
