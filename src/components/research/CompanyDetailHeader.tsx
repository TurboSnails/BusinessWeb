import React, { useLayoutEffect, useRef } from 'react'
import { Details } from '../ui/Details'
import { Link } from 'react-router-dom'
import { NDX_CODES } from '../../data/ndx100'
import { SPX_MEMBERS } from '../../../server/sp500Members.mjs'
import type { Company, Market } from '../../data/companies'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import type { CompanyValuation } from '../../features/company-valuation/model'
import type { NoteOverride } from '../../data/noteOverrides'
import type { ReportFreshness } from '../../features/signals/reportFreshness'
import { ChevronRight } from 'lucide-react'
import { ReachOddsNote } from '../../features/research/ReachOddsNote'
import CandidateButton from '../CandidateButton'
import { CompanyIcon } from '../CompanyIcon'
import { glueNumbers } from '../../utils/plainWrap'
import { currencyName, heroScenario, heroStatus, signedPct, splitPrice, splitRating, type HeroScenario } from './companyHero'
import { ValuationRolesPanel } from './HeaderStatus'
import type { ValuationRole } from './valuationRoles'
import { canUseValuationPage, isOwnerHere } from './ownerAccess'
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
  type HeaderScenarioBundle,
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
  /** 下次财报：有日程时给日期、确认状态与口径 */
  nextReport?: { label: string; date: string; status: string; detail?: string; source?: string }
  ratingTone?: string
  back: React.ReactNode
  metaDates?: CompanyDetailMetaDates
  /** 财报新旧提示（ReportFreshnessNotice）：研究早于财报时放进重点块，其余随估值依据展示 */
  freshnessNotice?: React.ReactNode
  freshness?: ReportFreshness
  freshnessStatus?: 'loading' | 'ready' | 'failed'
  /** 行情交易状态待核：不用旧报价 */
  unverified?: boolean
  /** 股价下面那一行：先不买 · 再跌 46% 才便宜（51.1 元） */
  verdictDrop?: number
  verdict?: string
  /** 研究方式提示，如「程序化初筛」 */
  researchTag?: string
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
  price,
  triple,
  currency,
  source,
  baseValue,
  sourceLabel,
  muted,
  rail = true,
}: {
  /** 三档只写数字、不画区间条 */
  rail?: boolean
  muted?: boolean
  price?: number
  triple: ScenarioTriple
  currency?: string
  source: string
  baseValue?: number
  sourceLabel?: string
}): JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)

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

  const showRail = rail && drawable.length > 0

  const pctOf = (v: number): number => {
    if (minV === undefined) return 0
    return ((v - minV) / span) * 100
  }

  let priceNote: string | undefined
  let priceLeft: string | undefined
  let priceAlign: PriceLabelAlign = 'center'
  // 综合估值三档叫「低/基准/高」，原研究叫「悲观/基准/乐观」：说法跟着本卡来源走
  const isValuation = triple.bear?.label === '低'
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
    const el = boxRef.current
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
    set('--price-in', priceLeft === undefined ? undefined : `${Math.min(100, Math.max(0, pctOf(price ?? 0)))}%`)
    const base = drawable.find(m => m.key === 'base')
    // 基准标签跟着刻度走，靠边时留出两侧标签的位置
    // 数字越长留得越宽（按手机上最窄的卡片 318 像素、每个字符约 8.5 像素算）
    const room = (side: string): number => Math.min(45, Math.max(30, ((side.length + (base?.display.length ?? 0) / 2) * 8.5 + 10) / 3.18))
    set('--base-label', base && `${Math.min(100 - room(marks[2]?.display ?? ''), Math.max(room(marks[0]?.display ?? ''), pctOf((base.low + base.high) / 2)))}%`)
  })

  const positionText = priceNote
    || (price !== undefined && baseValue !== undefined
      ? (price > baseValue ? '高于基准' : price < baseValue ? '低于基准' : '接近基准')
      : '位置未知')

  const aria = [
    `现价 ${price !== undefined ? fmtNum(price) : '未取得'}${currency ? ` ${currency}` : ''}`,
    ...marks.map(m => `${m.label} ${m.display}`),
    ...(rail ? [`现价${positionText}`] : []),
    `来源 ${sourceLabel ?? source}`,
  ].join('；')

  return (
    <div
      ref={boxRef}
      className={`cd-scenarios${muted ? ' is-muted' : ''}${showRail ? '' : ' is-text'}`}
      role="img"
      aria-label={aria}
      data-source={source}
      data-base={baseValue !== undefined ? String(baseValue) : undefined}
    >
      {drawable.length === 0 ? (
        <p className="cd-scenarios__empty">无可绘制数值，不绘制刻度；下方原文照显。</p>
      ) : showRail && (
        <div className="cd-scenarios__rail-wrap">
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

      {priceNote && showRail && (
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
      {meta.priceAgeStale ? ' · 便宜价和离现价多远都按这个价格算，重新取价后再用' : ''}
    </p>
  )
}

function marketOfCompany(market: Market, code: string): string {
  if (market === 'cn') return '沪深'
  if (market === 'hk') return '港股'
  const groups = []
  if (SPX_MEMBERS.includes(code.replace('-', '.'))) groups.push('标普 500')
  if (NDX_CODES.includes(code)) groups.push('纳指 100')
  return groups.join(' · ') || '美股非标普'
}

function headerModel(props: CompanyDetailHeaderProps) {
  const { price, currency, scenarios, scenRows, valuation, marketRefresh, note, companyRating, metaDates } = props
  const asOf = metaDates?.researchAsOf || metaDates?.scenarioAsOf
  const bundle = resolveHeaderScenarioBundle({ valuation, marketRefresh, price, currency, scenarios, scenRows, researchAsOf: asOf, note, companyRating })
  // 综合估值与研究情景三档相同时全页只有一套：同一个名称，不提示两套并存
  const oneSet = sameModelSet({ valuation, scenarios, scenRows, currency })
  const researchLabel = (oneSet ? oneSetLabel : researchSourceLabel)(asOf)
  const researchTriple = pickScenarioTriple(scenarios, scenRows, currency)
  const researchDrawable = [researchTriple.bear, researchTriple.base, researchTriple.bull].some(e => e && e.parsed.kind !== 'none')
  // 头部用综合估值、页面下方用原研究情景时，提示两套数并存（不合并、不改数值）。
  // 专题笔记给了情景价时页面下方也改用笔记三档（resolvePageScenarios，同一条件），只剩一套，不再提示；
  // 笔记不估值（卡内无三档）而下方仍有原研究情景时照旧提示。
  const fromValuation = bundle.source.startsWith('valuation')
  const noteDrivesPage = bundle.source === 'note' && !!bundle.triple.base
  const twoSets = !(oneSet && fromValuation) && (fromValuation || (bundle.source === 'note' && !noteDrivesPage)) && researchDrawable
  return {
    bundle, oneSet, researchLabel, researchTriple, twoSets,
    timing: fromValuation ? valuation?.value : undefined,
    noteEmpty: bundle.source === 'note' && !bundle.triple.base,
  }
}

const sourceName = (bundle: HeaderScenarioBundle): string => bundle.sourceLabel.split(' · ')[0]

function Odds({ view, price, threshold, currency }: { view: HeroScenario; price?: number; threshold?: number | null; currency?: string }): JSX.Element | null {
  const o = view.odds
  if (!o || price === undefined) return null
  const money = (v: number) => `${fmtNum(v)} ${currency === 'CNY' ? '元' : currencyName(currency ?? '')}`.trim()
  const gate = money(threshold ?? o.threshold)
  const tone = (v: number): string | undefined => (Math.abs(v) < 0.0005 ? undefined : v > 0 ? 'rf-up' : 'rf-down')
  return (
    <>
      <dl className="cd-odds">
        <div className="rf-metric rf-metric--lg"><dt className="rf-sub">{o.toBase >= 0 ? '涨到正常价' : '跌到正常价'}</dt><dd><b className={tone(o.toBase)}>{signedPct(o.toBase)}</b></dd></div>
        <div className="rf-metric rf-metric--lg"><dt className="rf-sub">{o.toBear <= 0 ? '跌到悲观价' : '涨到悲观价'}</dt><dd><b className={tone(o.toBear)}>{signedPct(o.toBear)}</b></dd></div>
        <div className="rf-metric rf-metric--lg"><dt className="rf-sub">涨的空间是跌的</dt><dd><b>{o.ratio === null ? '—' : `${o.ratio.toFixed(o.ratio < 0.1 ? 2 : 1)} 倍`}</b></dd></div>
      </dl>
      <p className="rf-sub">
        {o.note && `${o.note}。`}{glueNumbers(o.drop > 0
          ? `按这组估价，股价从 ${money(price)}跌到约 ${gate}时，上涨空间才约为下跌空间的两倍。到价后再核对财报。`
          : `现价已到便宜价（约 ${gate}）。先核对财报。`)}
      </p>
    </>
  )
}

/**
 * 重点块放哪套估价：程序另算的综合估值没有兑现日、或待核没采用时，改放研究里的三档，
 * 和下面「一句话结论」用同一套数；没采用的那套不在首屏列数，去估值标签看（几套估值怎么看）。
 */
function heroBundleOf(props: CompanyDetailHeaderProps, model: ReturnType<typeof headerModel>): { bundle: HeaderScenarioBundle; swapped: boolean } {
  const { bundle, twoSets, timing, researchTriple, researchLabel } = model
  const swapped = twoSets && bundle.source !== 'note' && (bundle.source === 'valuation-unreliable' || timing?.kind === 'undated')
  if (!swapped) return { bundle, swapped }
  const base = researchTriple.base?.parsed
  return {
    swapped,
    bundle: {
      source: 'research', title: bundle.title, triple: researchTriple, price: props.price,
      baseValue: base?.kind === 'point' ? base.value : undefined,
      premiumLabel: '', currency: props.currency, sourceLabel: researchLabel,
    },
  }
}

export default function CompanyDetailHeader(props: CompanyDetailHeaderProps): JSX.Element {
  const {
    market, name, code, sector, region, theme, rating, price, currency, note, scenarios,
    isCandidate, onToggleCandidate, candidateLink, valuationHref, dcfHref, notesHref, nextReport, ratingTone,
    back, metaDates, freshnessNotice, freshness, freshnessStatus, unverified, researchTag, verdict,
  } = props
  const model = headerModel(props)
  const { researchLabel, noteEmpty } = model
  const { bundle, swapped } = heroBundleOf(props, model)
  const timing = swapped ? undefined : model.timing
  // 只有一套情景时统一叫「悲观 / 基准 / 乐观」，与三情景表同名
  const { bear, bull } = bundle.triple
  const shown = bundle.oneSet ? { ...bundle.triple, bear: bear && { ...bear, label: '悲观' }, bull: bull && { ...bull, label: '乐观' } } : bundle.triple
  const view = heroScenario({ bundle, price, priceStale: metaDates?.priceAgeStale, quoteCurrency: currency, scenarios, freshness, freshnessStatus, noteDate: note?.noteDate, timing: timing?.kind })
  const status = heroStatus(freshness, freshness ? freshnessStatus : 'ready')
  const alert = freshness?.kind === 'stale' || freshness?.kind === 'note'
  const { label: ratingLabel, note: ratingText } = splitRating(rating)
  const big = price !== undefined ? splitPrice(price, currency) : null
  const priceDate = dateOnly(metaDates?.priceDate)
  const researchAsOf = dateOnly(metaDates?.researchAsOf)
  const lead = timing?.kind === 'future' ? `估的是 ${timing.date} 的价，不是目标价` : timing?.kind === 'undated' ? '没写哪年能到，不和现在比，不是目标价' : '研究时的假设，不是目标价'
  const report = freshness?.report

  return (
    <header className="cd-header">
      <div className="rf-top cd-topbar">
        <div className="cd-topbar__back">{back}</div>
        <div className="cd-actions">
          {candidateLink ?? (
            <span className="cd-actions__primary">
              <CandidateButton on={isCandidate} onClick={onToggleCandidate} />
            </span>
          )}
          {canUseValuationPage() && <Link to={valuationHref} className="rf-btn">估值模型</Link>}
          <Link to={dcfHref} className="rf-btn">DCF 估值</Link>
          {isOwnerHere() && <Link to={notesHref} className="rf-btn">研究笔记</Link>}
        </div>
      </div>

      <div className="rf-hero cd-hero">
        <div className="rf-hero__body cd-hero__body">
          <div className="cd-hero__left">
            <div className="cd-hero__name">
              <CompanyIcon market={market} code={code} name={name} large />
              <div>
                <h1 className="rf-title">{name}</h1>
                <p className="rf-sub">{[code, marketOfCompany(market, code), sector, region, theme].filter(Boolean).join(' · ')}</p>
              </div>
            </div>
            <p className="cd-hero__price">
              <span className="cd-sr-only">现价 </span>
              {big ? <strong className="rf-hero__big">{big.prefix}{big.whole}{big.fraction && <small>{big.fraction}</small>}{big.suffix && <small className="cd-hero__unit"> {big.suffix}</small>}</strong>
                : <strong className="rf-hero__big rf-hero__big--mid">现价未取得</strong>}
            </p>
            {verdict && <p className="cd-hero__verdict">{verdict}</p>}
            {verdict && props.verdictDrop !== undefined && <ReachOddsNote market={market} gap={props.verdictDrop} />}
            <p className={metaDates?.priceAgeStale ? 'rf-sub cd-hero__warn' : 'rf-sub'}>
              {unverified ? '交易状态待核，不用旧报价 · ' : ''}行情日 {priceDate ?? '待核'}{metaDates?.priceAgeStale ? ` · 已过 ${metaDates.priceAgeDays} 天，价格过期` : ''}
            </p>
            <p className="cd-hero__rating">
              <span className="rf-tag cd-rating" data-tone={ratingTone || 'gray'}>{ratingLabel}</span>
              {freshness?.kind === 'stale' && <span className="rf-tag">财报前的评级</span>}
              {researchTag && <span className="rf-tag">{researchTag}</span>}
            </p>
            {/* 财报前的旧评语不放在新结论旁边，下面「原来的研究写法」里还有 */}
            {ratingText && !(verdict && freshness?.kind === 'stale') && <p className="rf-hero__text">{ratingText}</p>}
            <p className="rf-sub cd-rating-src">评级依据：{note?.rating ? noteSourceLabel(note) : researchLabel}</p>
          </div>

          <div className="cd-hero__right">
            {alert && freshnessNotice}
            <p className="rf-sub">{noteEmpty ? noteSourceLabel(note!) : bundle.source === 'none' ? '估价' : `${sourceName(bundle)}${bundle.source === 'valuation-unreliable' ? '待核' : ''} · ${lead}`}</p>
            {bundle.source === 'valuation-unreliable' ? (
              <div className="cd-scenarios cd-scenarios--unreliable" data-source="valuation-unreliable" role="status">
                <p className="cd-scenarios__unreliable-body">
                  <strong>{view.reason}</strong>，未采用。
                  低 {displayOf(bundle.triple.bear?.parsed)}{' / '}基准 {displayOf(bundle.triple.base?.parsed)}{' / '}高 {displayOf(bundle.triple.bull?.parsed)}
                  {' · '}<a className="rn-link" href="#company-valuation">查看推导</a>
                </p>
              </div>
            ) : bundle.source === 'none' ? (
              <div className="cd-scenarios" data-source="none" role="status">
                <p className="cd-scenarios__empty">还没有能用的估价，说不准贵还是便宜。</p>
              </div>
            ) : noteEmpty ? (
              <div className="cd-scenarios" data-source="note" role="status">
                <p className="cd-scenarios__empty">{note?.scope ?? '专题笔记不估值，不给情景价与买入价'}</p>
              </div>
            ) : (
              <ScenarioBar
                price={bundle.price}
                triple={shown}
                currency={bundle.currency}
                source={bundle.source}
                baseValue={bundle.baseValue}
                sourceLabel={bundle.sourceLabel}
                rail={view.mode !== 'text'}
                muted={view.mode === 'muted'}
              />
            )}
            {view.reason && bundle.source !== 'valuation-unreliable' && <p className="rf-sub cd-hero__why">{view.reason}。</p>}
            <Odds view={view} price={price} threshold={note?.rating ? note.barValue : undefined} currency={bundle.currency ?? currency} />
          </div>
        </div>
        <dl className="rf-hero__cells">
          <div className="rf-metric"><dt className="rf-sub">最近财报</dt><dd><b>{report?.date ?? (freshnessStatus === 'loading' ? '核对中' : freshnessStatus === 'failed' ? '没读到' : '未知')}</b>{report?.period && <span className="rf-sub">{report.period}</span>}</dd></div>
          <div className="rf-metric"><dt className="rf-sub">{metaDates?.researchBasis === 'pricing' ? '研究定价日' : '研究日'}</dt><dd><b>{researchAsOf ?? '未知'}</b>{freshness?.noteDate && <span className="rf-sub">专题笔记 {freshness.noteDate}</span>}</dd></div>
          <div className="rf-metric">
            <dt className="rf-sub">{nextReport?.label ?? '下次财报'}</dt>
            <dd>{nextReport
              ? <><b><Link to="/earnings" title={nextReport.source}>{nextReport.date} {nextReport.status}</Link></b>{nextReport.detail && <span className="rf-sub">{nextReport.detail}</span>}</>
              : <b>{freshnessStatus === 'failed' ? '未取得' : '暂无日程'}</b>}</dd>
          </div>
          <div className="rf-metric"><dt className="rf-sub">研究状态</dt><dd><b data-tone={status.tone}><span className={`rf-dot${status.tone === 'none' ? '' : ` rf-dot--${status.tone}`}`} aria-hidden="true" />{status.text}</b></dd></div>
        </dl>
      </div>
    </header>
  )
}

/** 估值标签首节：几套估值各自的角色、日期、口径与被覆盖的结果 */
export function CompanyValuationBasis(props: CompanyDetailHeaderProps): JSX.Element {
  const { note, metaDates, freshness, freshnessNotice, valuationRoles = [] } = props
  const { bundle, oneSet, researchLabel, twoSets, timing, noteEmpty } = headerModel(props)
  const other = twoSets && (
    <p className="cd-meta-line cd-scenarios__other" data-research-source={researchLabel}>下方「几种算法比一比」、K 线图例与研究价位刻度用{researchLabel}，数值与本卡不同，两套各自保留。</p>
  )
  return (
    <section id="cd-valuation-roles" className="cd-basis" data-cd-title="几套估值怎么看" aria-label="估值依据与日期">
      <ValuationRolesPanel roles={valuationRoles} footer={other} />
      <Details foldId="head-more" className="cd-more">
        <summary className="summary-plain">价格是哪天的、怎么算的<ChevronRight className="rf-chevron" size={14} aria-hidden="true" /></summary>
        <p className="cd-scenarios__title">
          {bundle.title}
          <span className="cd-scenarios__disc"> · 模型假设，不是目标价</span>
        </p>
        {bundle.source !== 'valuation-unreliable' && (
          <p className="cd-premium" data-base={bundle.baseValue !== undefined ? String(bundle.baseValue) : undefined} data-source={bundle.source}>
            <span>{bundle.premiumLabel}</span>
            <span className="cd-premium__src">（{bundle.sourceLabel}）</span>
          </p>
        )}
        {freshness?.kind !== 'stale' && freshness?.kind !== 'note' && freshnessNotice}
        <MetaLine meta={metaDates && { ...metaDates, oneSet }} />
        {timing?.kind === 'future' && <p className="cd-meta-line">情景日期 {timing.date} · 未折现，价差不代表当前折价。</p>}
        {timing?.kind === 'undated' && <p className="cd-meta-line">兑现日未确定 · 仅展示参数变化对价格的影响，不参与现值判断。</p>}
        {bundle.noteLines?.filter(line => !(noteEmpty && line === note?.scope)).map(line => (
          <p key={line} className="cd-meta-line cd-scenarios__note" data-note-source={bundle.source === 'note' ? 'note' : 'model'}>{line}</p>
        ))}
      </Details>
      {valuationRoles.length === 0 && other}
    </section>
  )
}
