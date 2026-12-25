import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Segmented } from '../../components/ui/PageTabs'
import { DIMENSION_RULES, evaluate, MANUAL_NAMES, MARKETS, manualFields, RULE_VERSION, safeUrl, SIGNAL_LABEL, STATE_RULES, type CycleSnapshot, type Evidence, type Gauge, type MacroContext, type ManualDimension, type Market, type Observation, type TechnicalPoint } from './engine'
import { EMPTY_BUDGET, loadState, macroSchema, parseBackup, persistState, snapshotSchema, automaticSchema, breadthSchema, reportSchema, type AutomaticReport, type Budget, type LocalState, type ReviewLog } from './storage'
import { automaticRows, factLabel, factUsable, humanizeDetail, shadowState, type AutomaticSnapshot, type BreadthSnapshot } from './automation'
import CycleBacktest, { validBacktest, type BacktestData } from './CycleBacktest'
import HistorySpark from './HistorySpark'
import PlainCard from '../../components/PlainCard'
import { cycleLead } from './plainLead'
import ReportTimeline from './ReportTimeline'
import { dimensionProvenance, SOURCE_STATUS_LABEL, type BreadthHistory, type CnMarketData, type ExtraData, type HkPeHistory, type Provenance } from './provenance'
import { loadDataJson } from '../../utils/dataJson'
import './market-cycle.css'

const SOURCE_FILES = ['market-cycle.json', 'macro-cn.json', 'macro-us.json', 'market-cycle-auto.json', 'market-cycle-breadth.json', 'market-cycle-report.json']
/** 卡片展开后才读的长历史（cn-market-data 约 0.7 MB）；读不到不影响六维结论。 */
const EXTRA_FILES = ['cn-market-data.json', 'market-cycle-hk-pe-history.json', 'market-cycle-breadth-history.json'] as const
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const MORE_TABS = [{ id: 'history', label: '周报历史' }, { id: 'review', label: '复盘' }, { id: 'archive', label: '数据档案与补录' }, { id: 'backtest', label: '回测（样本内）' }, { id: 'rules', label: '规则与边界' }] as const
type MoreTab = typeof MORE_TABS[number]['id']
/** 一览矩阵的短标签（手机上六列很窄）；完整说法在单元格 title 与维度卡里。 */
const OVERVIEW_LABEL: Record<string, string> = { bottom: '偏低估', positive: '偏多', risk: '偏空', neutral: '中性' }
const CHECKS = ['已核对数据日期、来源与缺失项', '已复核多空冲突及策略失效条件', '已检查策略资金范围与回撤预算', '已写明本次动作或继续观察的理由']
const DIMENSIONS: ManualDimension[] = ['valuation', 'funding', 'breadth']
const DIMENSION_SHORT: Record<string, string> = { valuation: '估值', funding: '资金', breadth: '宽度', macro: '流动性', technical: '技术', overseas: '海外' }
const SOURCE_NAMES: Record<string, string> = { 'csi300-erp': '沪深300估值', 'hsi-pe': '恒指PE', 'hstech-pe': '恒科PE', 'hsi-official-pe': '恒指官方PE分位', 'hstech-official-pe': '恒科官方PE分位', 'hsi-pe-history': '恒指第三方PE（已停更）', margin: '两市融资', 'cn-funding': 'A股融资占比', 'cn-turnover': 'A股成交额基准', 'fred-hkd': '港元汇率', 'yahoo-cnh': '离岸人民币', 'sse-etf': '沪市ETF份额', 'szse-etf': '深市ETF份额', 'hk-south': '南向资金', 'hk-liquidity': '恒科成交额', 'hstech-liquidity': '恒科成交额', 'hsi-turnover': '恒指成交额', 'us-fwd-pe': '美股Forward PE' }
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })
const f = (v: number | null | undefined, digits = 2) => v == null ? '—' : v.toFixed(digits)
const thousands = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct1 = (v: number | null | undefined) => v == null ? '—' : `${(v * 100).toFixed(1).replace('-', '−')}%`
const beijing = (iso: string) => new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
const humanIssue = (issue: string) => humanizeDetail(issue.replace(/^([a-z0-9-]+):\s*/, (_, id: string) => SOURCE_NAMES[id] ? `${SOURCE_NAMES[id]}：` : `${id}：`).replaceAll('fetch failed', '网络请求失败').replaceAll('The operation was aborted due to timeout', '请求超时'))
const splitDetail = (text: string) => { const i = text.indexOf('。'); return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 1).trim()] }
const evidenceLabel = (row: Evidence) => row.signal !== 'missing' ? SIGNAL_LABEL[row.signal]
  : row.pendingReason ?? (row.date && row.source && safeUrl(row.source) ? '部分数据待补齐' : '待补齐')
const signalOf = (row?: Evidence) => row?.available ? row.signal : 'missing'
/** Dimensions whose vote moved between two evidence sets, e.g. "技术 中性→偏空 / 风险". */
function changes(before: Evidence[] | undefined, after: Evidence[]): string[] {
  if (!before) return []
  return after.flatMap(row => {
    const prior = before.find(r => r.id === row.id)
    if (!prior?.available || !row.available) return []
    const was = signalOf(prior), now = signalOf(row)
    return was === now ? [] : [`${DIMENSION_SHORT[row.id] ?? row.name} ${SIGNAL_LABEL[was]}→${SIGNAL_LABEL[now]}`]
  })
}
function download(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function GaugeBar({ g }: { g: Gauge }): JSX.Element {
  const unit = g.unit === '个百分点' ? '%' : g.unit
  const pct = (v: number) => Math.max(0, Math.min(100, (v - g.min) / (g.max - g.min) * 100))
  const at = (v: number) => `${pct(v).toFixed(2)}%`
  const show = (v: number) => `${Number(v.toFixed(g.digits))}${unit}`
  const current = g.zones.find((z, i) => g.value < z.to || i === g.zones.length - 1)
  // Percentage coordinates keep the SVG fluid without inline styles; text stays undistorted.
  return <div className="cycle-gauge" role="img" aria-label={`${g.label}：${show(g.value)}。${g.hint}`}>
    <div className="cycle-gauge__label"><span>{g.label}</span><strong>{show(g.value)}</strong></div>
    <svg className="cycle-gauge__svg" width="100%" height="48" aria-hidden="true">
      {g.zones.map(z => <g key={z.label}>
        <rect x={at(z.from)} y="8" width={`${(pct(z.to) - pct(z.from)).toFixed(2)}%`} height="22" className={`cycle-gauge__zone cycle-gauge__zone--${z.tone}${z === current ? ' is-current' : ''}`} />
        <text x={`${((pct(z.from) + pct(z.to)) / 2).toFixed(2)}%`} y="23" textAnchor="middle" className="cycle-gauge__zone-label">{pct(z.to) - pct(z.from) >= 12 ? z.label : ''}</text>
      </g>)}
      {g.zones.slice(0, -1).map(z => <g key={`edge-${z.to}`}><line x1={at(z.to)} x2={at(z.to)} y1="8" y2="30" className="cycle-gauge__edge" /><text x={at(z.to)} y="44" textAnchor="middle" className="cycle-gauge__tick">{Number(z.to.toFixed(2))}{unit}</text></g>)}
      {g.prior !== undefined && <circle cx={at(g.prior)} cy="19" r="5" className="cycle-gauge__prior" />}
      <line x1={at(g.value)} x2={at(g.value)} y1="2" y2="36" className="cycle-gauge__marker" />
      <circle cx={at(g.value)} cy="3" r="3.5" className="cycle-gauge__marker-head" />
    </svg>
    <p className="cycle-gauge__hint">{g.prior !== undefined && <span className="cycle-gauge__legend"><span className="cycle-gauge__key" />{'本期 '}<span className="cycle-gauge__key is-prior" />{`${g.priorLabel ?? '前值'} ${show(g.prior)}；`}</span>}{g.hint}</p>
  </div>
}

function TrendChart({ points, period }: { points: TechnicalPoint[]; period: string }): JSX.Element {
  const data = points.slice(-80)
  const [selection, setSelection] = useState<number | null>(null)
  const at = Math.min(selection ?? data.length - 1, data.length - 1)
  const p = data[at]
  if (!p) return <p className="macro-muted">暂无可用完整{period}线，重新读取快照或补齐行情后显示。</p>
  const values = data.flatMap(p => [p.close, p.upper ?? p.close, p.lower ?? p.close])
  const min = Math.min(...values), span = Math.max(...values) - min || 1
  const x = (i: number) => 18 + i / Math.max(1, data.length - 1) * 764
  const y = (v: number) => 194 - (v - min) / span * 176
  const path = (key: 'close' | 'mid' | 'upper' | 'lower') => data.map((p, i) => p[key] == null ? '' : `${i === 0 || data[i - 1][key] == null ? 'M' : 'L'}${x(i).toFixed(1)},${y(p[key]!).toFixed(1)}`).join(' ')
  return <figure className="cycle-chart">
    <svg role="img" aria-label={`最近${data.length}个完整${period}收盘与布林带`} viewBox="0 0 800 216" preserveAspectRatio="none">
      <path d={path('upper')} className="cycle-chart__band" /><path d={path('lower')} className="cycle-chart__band" />
      <path d={path('mid')} className="cycle-chart__mid" /><path d={path('close')} className="cycle-chart__price" />
      <line x1={x(at)} x2={x(at)} y1="12" y2="200" className="cycle-chart__cursor" />
      {/* 零长度圆头线段代替 circle：手机上 SVG 被纵向拉伸时点仍是圆的 */}
      <path d={`M${x(at).toFixed(1)},${y(p.close).toFixed(1)}h0`} className="cycle-chart__dot" />
    </svg>
    <label className="cycle-chart__slider">查看历史{period}读数<input type="range" min="0" max={data.length - 1} value={at} onChange={e => setSelection(Number(e.target.value))} /></label>
    <figcaption><strong>{p.date}</strong><span>收盘 {f(p.close)}</span><span>20期线 {f(p.mid)}</span><span>{period}RSI {f(p.rsi, 1)}</span><span>MACD柱 {f(p.histogram)}</span><span>带宽 {f(p.bandwidth, 1)}%</span></figcaption>
    <p className="macro-muted">实线为收盘，虚线为20期均线，浅线为上下轨。历史滑块仅查看指标，不回填历史六维判断。</p>
  </figure>
}

function ProvenanceBlock({ p, row }: { p: Provenance; row: Evidence }): JSX.Element {
  return <div className="cycle-prov">
    <h5>数据来源与时效</h5>
    <ul>{p.sources.map(src => <li key={src.label} className={`cycle-prov__item is-${src.status}`}>
      <span className="cycle-prov__status">{SOURCE_STATUS_LABEL[src.status]}</span>
      <span className="cycle-prov__label">{src.url && safeUrl(src.url) ? <a href={src.url} target="_blank" rel="noreferrer">{src.label}</a> : src.label}</span>
      <span className="cycle-prov__meta">{[src.latest && `最新 ${src.latest}`, src.since && `序列自 ${src.since} 起`, src.points && `${src.points.toLocaleString()}个点`, src.frequency].filter(Boolean).join(' · ') || '—'}</span>
      {src.note && <span className="cycle-prov__note">{src.note}</span>}
    </li>)}</ul>
    {!row.available && <p className="cycle-prov__missing"><strong>本期不计票：</strong>{row.pendingReason ?? '数据缺失或过期'}。{p.missing ?? ''}缺失维度不当作中性票。</p>}
  </div>
}

function EvidenceCard({ row, market, open, onToggle, provenance, technical }: { row: Evidence; market: Market; open: boolean; onToggle(): void; provenance: Provenance | null; technical?: React.ReactNode }): JSX.Element {
  const headline = row.headline ?? splitDetail(row.detail)[0]
  const rest = row.headline ? row.detail : splitDetail(row.detail)[1]
  const bodyId = `cycle-dim-${row.id}`
  return <article className={`cycle-row${open ? ' is-open' : ''}`}>
    <h4 className="cycle-row__head"><button type="button" className="cycle-row__toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
      <span className="cycle-row__name">{row.name}</span>
      <span className={`cycle-signal cycle-signal--${row.signal}`}>{evidenceLabel(row)}</span>
      <span className="cycle-row__headline">{headline}</span>
      <span className="cycle-row__chev" aria-hidden="true" />
    </button></h4>
    {open && <div id={bodyId} className="cycle-row__body">
      <div className="cycle-row__meta"><span>{row.date ? `观测：${row.date}` : '尚无有效观测日期'}</span>{row.source && safeUrl(row.source) && <a href={row.source} target="_blank" rel="noreferrer">公开来源</a>}</div>
      {rest && <p>{rest}</p>}
      {row.available && row.gauges?.map(g => <GaugeBar key={g.label} g={g} />)}
      <p className="cycle-row__rule">判定规则：{DIMENSION_RULES[row.id]?.(market)}</p>
      {row.methodDetail && <details className="cycle-method"><summary>数据口径与来源</summary><p>{row.methodDetail}</p></details>}
      {provenance && <ProvenanceBlock p={provenance} row={row} />}
      {technical}
      {provenance?.charts.map(spec => <HistorySpark key={spec.id} spec={spec} />)}
      {provenance?.pendingCharts && <p className="macro-muted">{provenance.pendingCharts}</p>}
    </div>}
  </article>
}

/** 结论卡「检验状态」只需一行样本内数字；与回测页签共用 loadDataJson 的请求与缓存。读不到时只显示文字。 */
function useBacktestSummary(): BacktestData | null {
  const [data, setData] = useState<BacktestData | null>(null)
  useEffect(() => {
    let alive = true
    loadDataJson<unknown>('market-cycle-backtest.json').catch(() => null).then((body: unknown) => { if (alive) setData(validBacktest(body) ? body : null) })
    return () => { alive = false }
  }, [])
  return data
}

export default function MarketCycleView(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const market: Market = MARKETS.some(m => m.id === params.get('market')) ? params.get('market') as Market : 'csi300'
  const [initial] = useState(loadState)
  const [local, setLocal] = useState<LocalState>(initial.state)
  const [status, setStatus] = useState(initial.error)
  const [report, setReport] = useState<AutomaticReport | null>(null)
  const [automatic, setAutomatic] = useState<AutomaticSnapshot | null>(null)
  const [breadth, setBreadth] = useState<BreadthSnapshot | null>(null)
  const [manualModes, setManualModes] = useState<Partial<Record<Market, ManualDimension[]>>>({})
  const [snapshot, setSnapshot] = useState<CycleSnapshot | null>(null)
  const [cn, setCn] = useState<MacroContext | null>(null), [us, setUs] = useState<MacroContext | null>(null)
  const [loading, setLoading] = useState(true), [errors, setErrors] = useState<string[]>([]), [reload, setReload] = useState(0)
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const [checks, setChecks] = useState<boolean[]>(CHECKS.map(() => false)), [note, setNote] = useState('')
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({})
  const [extra, setExtra] = useState<ExtraData | null>(null), [extraWanted, setExtraWanted] = useState(false)
  const [more, setMore] = useState<MoreTab>('history')
  const anchorRef = useRef<HTMLDivElement>(null), pendingScroll = useRef(false), moreRef = useRef<HTMLElement>(null)
  const backtest = useBacktestSummary()
  const asOf = today()
  const assess = (m: Market) => {
    const own = local.observations[m] ?? {}
    const base = evaluate(m, snapshot?.markets[m], own, cn, us, asOf)
    const collected = automaticRows(m, automatic, breadth, asOf, base.newHigh)
    const result = evaluate(m, snapshot?.markets[m], own, cn, us, asOf, collected, manualModes[m] ?? [])
    return { collected, result, shadow: shadowState(result.rows) }
  }
  const all = Object.fromEntries(MARKETS.map(m => [m.id, assess(m.id)])) as Record<Market, ReturnType<typeof assess>>
  const { collected, result, shadow } = all[market]
  const manual = local.observations[market] ?? {}
  const budget = local.budgets[market] ?? EMPTY_BUDGET
  const manualOnly = manualModes[market] ?? []
  const marketLabel = MARKETS.find(m => m.id === market)?.label
  const facts = [...new Map((automatic?.facts ?? []).filter(fact => fact.market === market || fact.market === 'all').sort((a, b) => a.observationDate.localeCompare(b.observationDate)).map(fact => [`${fact.market}-${fact.metricId}`, fact])).values()]
  const issues = [...(automatic?.issues ?? []), ...(breadth?.issues ?? [])]
  const latestEvidence = result.rows.flatMap(r => r.available && r.date ? r.date.split(' / ') : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= asOf).sort().at(-1)
  const [thisWeek, lastWeek] = report?.records ?? []
  const thisMarket = thisWeek?.markets[market], lastMarket = lastWeek?.markets[market]
  const comparedRows = thisMarket?.rows.filter(row => row.available && lastMarket?.rows.some(prior => prior.id === row.id && prior.available)).length ?? 0
  const weekChanges = thisMarket && lastMarket ? changes(lastMarket.rows, thisMarket.rows) : []
  const sinceReport = thisMarket ? changes(thisMarket.rows, result.rows) : []
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setLoading(true)
    const files = SOURCE_FILES
    void Promise.allSettled(files.map(async (file, i) => {
      // 与其它页面共享请求与会话缓存（宏观快照等）；点「重新读取数据」时跳过会话缓存
      const body = await loadDataJson<unknown>(file, { signal: controller.signal, fresh: reload > 0 }).catch(() => { throw new Error(file) })
      return i === 0 ? snapshotSchema.parse(body) : i === 3 ? automaticSchema.parse(body) : i === 4 ? breadthSchema.parse(body) : i === 5 ? reportSchema.parse(body) : macroSchema.parse(body)
    })).then(out => {
      if (!active) return
      const failed: string[] = []
      out.forEach((r, i) => {
        if (r.status === 'rejected') { failed.push(files[i]); return }
        if (i === 0) setSnapshot(r.value as CycleSnapshot)
        else if (i === 1) setCn(r.value as MacroContext)
        else if (i === 2) setUs(r.value as MacroContext)
        else if (i === 3) setAutomatic(r.value as AutomaticSnapshot)
        else if (i === 4) setBreadth(r.value as BreadthSnapshot)
        else setReport(r.value as AutomaticReport)
      })
      setErrors(failed); setLoading(false); setChecks(CHECKS.map(() => false))
    })
    return () => { active = false; controller.abort() }
  }, [reload])
  useEffect(() => { setChecks(CHECKS.map(() => false)); setNote('') }, [market])
  // 长历史只在第一次展开维度卡片时读取，首屏只读六份周期数据
  useEffect(() => {
    if (!extraWanted) return
    let active = true
    void Promise.all(EXTRA_FILES.map(file => loadDataJson<unknown>(file).catch(() => null))).then(([cnMarket, hkPe, breadthHistory]) => {
      if (!active) return
      setExtra({
        cnMarket: isObj(cnMarket) && isObj(cnMarket.series) ? cnMarket as unknown as CnMarketData : null,
        hkPe: isObj(hkPe) && Array.isArray(hkPe.rows) ? hkPe as unknown as HkPeHistory : null,
        breadthHistory: isObj(breadthHistory) && isObj(breadthHistory.markets) ? breadthHistory as unknown as BreadthHistory : null,
      })
    })
    return () => { active = false }
  }, [extraWanted])
  // 在一览里换指数后：结论卡已完整可见就不动；否则把它滚到吸顶导航下方（scroll-margin-top 由 CSS 给出）。焦点留在按下的按钮上。
  useLayoutEffect(() => {
    if (!pendingScroll.current) return
    pendingScroll.current = false
    const el = anchorRef.current
    if (!el || typeof el.scrollIntoView !== 'function') return
    const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0
    const r = el.getBoundingClientRect(), room = window.innerHeight - margin
    const fullyVisible = r.top >= margin && r.bottom <= window.innerHeight
    // 比视口还高的卡片：顶部已在可视区上部就不再挪
    const headVisible = r.height > room && r.top >= margin && r.top <= margin + room * 0.25
    if (fullyVisible || headVisible) return
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }, [market])

  const selectMarket = (id: Market) => {
    if (id !== market) pendingScroll.current = true
    setParams(p => { const next = new URLSearchParams(p); next.set('market', id); return next }, { replace: true })
  }
  const openBacktest = () => {
    setMore('backtest')
    requestAnimationFrame(() => moreRef.current?.scrollIntoView?.({ block: 'start' }))
  }
  const toggleCard = (id: string) => { setExtraWanted(true); setOpenCards(old => ({ ...old, [id]: !old[id] })) }
  const allOpen = result.rows.every(row => openCards[row.id])
  const toggleAll = () => { setExtraWanted(true); setOpenCards(Object.fromEntries(result.rows.map(row => [row.id, !allOpen]))) }
  function commit(next: LocalState, message: string): boolean {
    try { persistState(next); setLocal(next); setStatus(message); return true }
    catch (error) { setStatus(error instanceof Error && error.name === 'ZodError' ? '保存失败：请检查资金是否非负、仓位与回撤是否在0～100%内。未保存的修改仍在本页。' : '保存失败：本机存储不可用或空间不足。请先导出备份；未保存的修改仍在本页。'); return false }
  }
  function updateObservation(id: ManualDimension, patch: Partial<Observation>) {
    const o = manual[id] ?? { date: '', source: '', values: {} }
    setLocal({ ...local, observations: { ...local.observations, [market]: { ...manual, [id]: { ...o, ...patch } } } })
    setChecks(CHECKS.map(() => false))
    setStatus('有未保存的补录修改；点击“保存补录”后留在本机。')
  }
  function updateBudget(key: keyof Budget, value: string) {
    setLocal({ ...local, budgets: { ...local.budgets, [market]: { ...budget, [key]: value.trim() === '' ? null : Number(value) } } })
    setChecks(CHECKS.map(() => false))
    setStatus('有未保存的预算修改；点击“保存预算”后留在本机。')
  }
  const budgetReady = budget.capital !== null && budget.capital > 0 && budget.maxDrawdown !== null && budget.maxDrawdown > 0 && budget.maxDrawdown <= 100 && budget.maxPosition !== null && budget.maxPosition > 0 && budget.maxPosition <= 100 && budget.currentPosition !== null && budget.currentPosition >= 0 && budget.currentPosition <= 100
  const overLimit = budgetReady && budget.currentPosition! > budget.maxPosition!
  function generateReviewDraft() {
    if (note.trim()) return
    const missing = result.rows.filter(row => !row.available).map(row => row.name)
    setNote([`${asOf} · ${marketLabel}复盘草稿（待本人确认）`,
      `观察状态：${result.summary.state}。`,
      `赔率区域：${shadow.valuationZone}；趋势：${shadow.trendState}；风险约束：${riskGate}。`,
      `六维读数：${result.rows.map(row => `${row.name}：${evidenceLabel(row)}`).join('；')}。`,
      ...(weekChanges.length || sinceReport.length ? [`较上期变化：${[...weekChanges, ...sinceReport].join('；')}。`] : []),
      missing.length ? `缺失证据：${missing.join('、')}；缺失不视为中性或买入信号。` : '本期六维证据齐备，仍需本人核对来源与风险预算。',
      '本人实际操作与理由：待填写。'].join('\n'))
    setChecks(CHECKS.map(() => false))
    setStatus('已生成当前证据摘要，尚未保存；请补充本人实际决定并完成核对。')
  }
  function saveReview() {
    if (!checks.every(Boolean)) return
    const log: ReviewLog = { id: `${Date.now()}-${market}`, savedAt: new Date().toISOString(), market, version: RULE_VERSION, state: result.summary.state, note: note.trim() || '继续观察，等待补齐证据。', rows: result.rows, budget: { ...budget }, observations: manual,
      inputs: { ...(snapshot?.markets[market] ? { price: snapshot.markets[market] } : {}), cn, us, automatic, breadth, manualOnly } }
    if (commit({ ...local, logs: [log, ...local.logs].slice(0, 52) }, '复盘已保存，保留当时证据与规则版本。')) setChecks(CHECKS.map(() => false))
  }
  async function restore(file: File | undefined) {
    if (!file) return
    try { const next = parseBackup(await file.text()); if (commit(next, '备份已恢复。')) setChecks(CHECKS.map(() => false)) }
    catch { setStatus('导入失败：备份格式、版本或数值不合法，原记录未改动。') }
  }
  const initialLoad = loading && reload === 0
  const sources = [snapshot, cn, us, automatic, breadth, report]
  const retained = errors.filter(file => sources[SOURCE_FILES.indexOf(file)] !== null)
  const riskGate = result.summary.valid ? shadow.riskGate : '暂无有效证据'
  const provenanceOf = (row: Evidence): Provenance | null => openCards[row.id] ? dimensionProvenance({ market, row, asOf, automatic, breadth, snapshot, cn, us, extra }) : null
  const marketLogs = local.logs.filter(log => log.market === market)
  const missingCells = (row: Evidence) => row.available ? OVERVIEW_LABEL[signalOf(row)] : row.pendingReason ?? SIGNAL_LABEL.missing
  const lead = cycleLead(MARKETS.map(m => ({ id: m.id, name: m.label.split(' · ')[1], state: all[m.id].result.summary.state })))
  const inDefense = result.summary.state === '趋势防守'
  const gateWeek = result.weekly.at(-1)
  // 周报按新到旧排列：从最新一期往回数，连续几期该指数记录为趋势防守
  const defenseWeeks = report ? report.records.findIndex(r => r.markets[market]?.legacyState !== '趋势防守') : -1
  const defenseRun = !report ? null : defenseWeeks < 0 ? report.records.length : defenseWeeks
  const bt = backtest?.markets[market], bt10 = bt?.variants.lag1_cost10bp
  const { valid, positive, risk, bottom } = result.summary
  const count = (n: number) => <strong>{valid ? n : '—'}</strong>
  return <section className="cycle-board" aria-label="A股港股美股牛熊周期">
    <header className="cycle-intro"><div><h2>用完整周与月，观察牛熊周期</h2><p>估值看赔率，资金看燃料，趋势决定何时复核。每周15分钟，少做一次情绪决策。</p></div><div className="cycle-intro__actions"><span className="cycle-version">观察、未经检验 · 非交易指令</span><button type="button" className="tool-btn" disabled={loading} onClick={() => { setReload(n => n + 1); setChecks(CHECKS.map(() => false)) }}>{loading ? initialLoad ? '读取中…' : '重新读取中…' : '重新读取数据'}</button></div></header>
    {loading && <p role="status" className="cycle-notice">{initialLoad ? '正在读取五个指数的周期数据…' : '正在重新读取周期数据，完成后更新读数。'}</p>}
    {!loading && errors.length > 0 && <p role="alert" className="cycle-notice">{errors.length === SOURCE_FILES.length ? '全部' : '部分'}数据读取失败，{errors.length}个数据文件未能加载：{errors.join('、')}。{retained.length > 0 && `沿用上次读取的数据及日期：${retained.join('、')}。`}{errors.length < SOURCE_FILES.length && '本次成功读取的数据仍可查看。'}</p>}
    {!initialLoad && <>
    {lead && <PlainCard testId="cycle-lead" tone={lead.tone} title={lead.title} rows={lead.rows}
      action={<>不用动。照这个买卖能不能多赚，还没有检验过；股票放多少，只看<Link to="/invest/strategy">综合策略</Link>。</>}
      note="偏弱的意思：连续两周的收盘，都低于最近 20 周的平均价。" />}
    {snapshot?.warnings.map(w => <p key={w} className="cycle-notice">{w}</p>)}

    <section className="cycle-overview-wrap" aria-labelledby="cycle-overview-title">
      <div className="cycle-toolbar"><h3 id="cycle-overview-title">五个指数一览</h3><span className="macro-muted">{automatic ? `自动数据更新于 ${beijing(automatic.generatedAt)}（北京时间）` : '自动采集快照未读取'}</span></div>
      <div className="cycle-overview" role="table" aria-label="五个指数六维读数">
        <div role="row" className="cycle-overview__head"><span role="columnheader">市场</span><span role="columnheader">观察状态</span>{result.rows.map(row => <span key={row.id} role="columnheader">{DIMENSION_SHORT[row.id]}</span>)}</div>
        {MARKETS.map(m => { const r = all[m.id].result; return <div role="row" key={m.id} className={m.id === market ? 'is-current' : undefined} aria-current={m.id === market || undefined}>
          <span role="cell"><button type="button" className="cycle-overview__market" aria-label={m.label} aria-current={m.id === market || undefined} onClick={() => selectMarket(m.id)}>{m.label.split(' · ')[1]}</button></span>
          <span role="cell" className="cycle-overview__state">{r.summary.state}</span>
          {r.rows.map(row => <span role="cell" key={row.id} className={`cycle-dot cycle-dot--${signalOf(row)}`} title={`${row.name}：${evidenceLabel(row)}`}><span className="cycle-dot__mark" aria-hidden="true" />{missingCells(row)}</span>)}
        </div> })}
      </div>
      <p className="macro-muted">点指数名切换下方结论与证据。美股两行（标普500、纳指100）为观察版；美股仓位以 <Link to="/invest/strategy">综合策略</Link> 为准，这里的状态只用来复核。灰圈为本期不计票的维度，文字写明缺什么。</p>
    </section>

    <div className="cycle-summary" ref={anchorRef}>
      <p className="cycle-summary__tag"><span className="cycle-badge">观察、未经检验</span><span className="macro-muted">{marketLabel} · {latestEvidence ? `证据最新至 ${latestEvidence}` : '尚无有效证据日期'}</span></p>
      <h3>{result.summary.state}</h3>
      <p className="cycle-summary__lead">{STATE_RULES.find(r => r.state === result.summary.state)?.lead}</p>
      <div className="cycle-basis">
        <h4 className="cycle-basis__title">判定依据</h4>
        {inDefense ? <ul className="cycle-basis__list">
          <li>只由 20 周线闸门决定：{STATE_RULES[0].rule.replace('，不看其他维度。', '。')}</li>
          {gateWeek?.mid != null && <li>{gateWeek.date} 周收盘 <strong>{thousands(gateWeek.close)}</strong>，{gateWeek.close < gateWeek.mid ? '低于' : '高于'} 20 周线（{thousands(gateWeek.mid)}）<strong>{Math.abs((gateWeek.close / gateWeek.mid - 1) * 100).toFixed(1)}%</strong>。</li>}
          {defenseRun ? <li>最近已连续 <strong>{defenseRun}</strong> 期周报为趋势防守。</li> : null}
          <li>解除条件：任一完整周收盘回到 20 周线或以上，就不再是「连续两周在线下」，防守随即解除（周五收盘后于周六确认）。</li>
          <li>其余五维本期不参与判定，下面的票数只作背景。</li>
        </ul> : <p>按顺序匹配到「{result.summary.state}」：{STATE_RULES.find(r => r.state === result.summary.state)?.rule}</p>}
        <p className="cycle-basis__xref">「<Link to="/monitor?tab=cycles">周期位置</Link>」看几年尺度的位置，{inDefense ? '这里只看最近几周的趋势闸门' : '这里看最近几周到几个月的六维证据'}，两者可以同时成立。</p>
      </div>
      <p className="cycle-counts">{inDefense ? '背景票数' : '六维票数'}：<span>有效 <strong>{valid}</strong>/6</span> · <span>偏多 {count(positive)}</span> · <span>偏空 / 风险 {count(risk)}</span> · <span>偏低估 {count(bottom)}</span></p>
      <p className="macro-muted cycle-summary__note">{result.summary.note}</p>
      {overLimit && <p className="cycle-alert">当前策略仓位已超过你自定的上限，请复核。</p>}
      <ul className="cycle-chips" aria-label="分层读数">{[['赔率', shadow.valuationZone], ['趋势', shadow.trendState], ['风险约束', riskGate], ['数据质量', shadow.dataQuality]].map(([k, v]) => <li key={k}><span>{k}</span>{v}</li>)}</ul>
      <div className="cycle-changes">
        {thisWeek && thisMarket ? <p><strong>较上期：</strong>{lastWeek && lastMarket ? weekChanges.length ? `周报${lastWeek.weekEnding}→${thisWeek.weekEnding}：${weekChanges.join('；')}` : comparedRows ? `周报${lastWeek.weekEnding}→${thisWeek.weekEnding}，${comparedRows}个可比较维度无变化` : `两期周报缺少可比较的维度` : `周报${thisWeek.weekEnding}缺少上期指数记录，暂无周度对比`}{sinceReport.length ? `。周报后新数据：${sinceReport.join('；')}` : ''}。{inDefense ? '' : `趋势连续确认 ${thisMarket.shadow.confirmations}/2 周。`}</p>
          : <p className="macro-muted">{report ? '周报缺少该指数记录，暂无周度对比。' : '自动周报未读取，暂无周度对比。'}</p>}
      </div>
      <div className="cycle-tested" role="group" aria-labelledby="cycle-tested-title">
        <h4 id="cycle-tested-title" className="cycle-basis__title">检验状态</h4>
        <p><strong>已检验（仅样本内）：</strong>「连续两周收于20周线下 → 趋势防守，收回即解除」。{bt && bt10 && `${bt.label} ${bt.start.slice(0, 7)}～${bt.end.slice(0, 7)}，含 10bp 成本、滞后一周成交：防守年化 ${pct1(bt10.cagr)}、最大回撤 ${pct1(bt10.maxDrawdown)}，一直持有 ${pct1(bt.buyHold.cagr)}、${pct1(bt.buyHold.maxDrawdown)}；触发 ${bt.episodeCount} 次，已结束的 ${bt.closedEpisodes} 次里 ${bt.whipsaws} 次买回价不低于卖出价（没省下钱，未计成本）。`}<button type="button" className="cycle-linkbtn" onClick={openBacktest}>看回测</button></p>
        <p><strong>未检验：</strong>六维投票与其余状态（观察状态，未经检验）——没有回测，也没有样本外验证；不是牛熊概率或买卖信号。</p>
      </div>
      <details className="cycle-rules"><summary>这个结论怎么来的？（共6个维度，按顺序匹配第一条）</summary><ol>{STATE_RULES.map(r => <li key={r.state} className={r.state === result.summary.state ? 'is-current' : undefined}><strong>{r.state}</strong>：{r.rule}</li>)}</ol><p className="macro-muted">每个维度先各自判成 偏多 / 偏空 / 偏低估 / 中性 / 数据不足，再按上表汇总；缺失或过期的维度不计票，也不当作中性。分层读数（cycle-shadow-v2）把赔率与趋势分开看：低估可以与趋势防守并存；正向趋势需连续两份完整周确认，风险即时生效；少于4个有效维度或缺估值 / 宽度时暂停提高风险。页面刷新不增加确认次数。</p></details>
    </div>

    <section className="cycle-evidence-wrap" aria-labelledby="cycle-evidence-title">
      <div className="cycle-toolbar"><h3 id="cycle-evidence-title">六维证据</h3><button type="button" className="tool-btn" onClick={toggleAll}>{allOpen ? '全部收起' : '全部展开'}</button></div>
      <p className="macro-muted">每行是该维本期投票与读数；点开看来源、观测日、底层序列从哪年开始、缺失或过期原因，以及原始读数走势（只展示，不回算历史投票）。</p>
      <div className="cycle-evidence">{result.rows.map(row => <EvidenceCard key={row.id} row={row} market={market} open={!!openCards[row.id]} onToggle={() => toggleCard(row.id)} provenance={provenanceOf(row)}
        technical={row.id === 'technical' ? <div className="cycle-section--inline"><div className="cycle-toolbar"><h5>趋势与持仓防线</h5><Segmented label="图表周期" items={[{ id: 'week', label: '周线' }, { id: 'month', label: '月线' }]} value={period} onChange={setPeriod} /></div><TrendChart key={`${market}-${period}`} points={period === 'week' ? result.weekly : result.monthly} period={period === 'week' ? '周' : '月'} />{snapshot?.markets[market] && <p className="macro-muted">行情快照抓取于 {beijing(snapshot.markets[market]!.fetchedAt)}；图表只用已完成的周 / 月K线，周五收盘后于周六确认。</p>}</div> : undefined} />)}</div>
    </section>

    <section className="cycle-section cycle-more" aria-label="周报历史、复盘、数据档案与回测" ref={moreRef}>
      <Segmented label="更多内容" items={[...MORE_TABS]} value={more} onChange={setMore} />
      <p role="status" aria-live="polite" className="cycle-status">{status}</p>

      {more === 'history' && <div className="cycle-panel"><h3>周报历史</h3><ReportTimeline report={report} market={market} /></div>}

      {more === 'review' && <div className="cycle-panel">
        <h3 id="cycle-review-title">本周 / 本月复盘</h3>
        <details><summary>本人策略资金与风险预算{budgetReady ? `：${budget.capital!.toLocaleString()}元 · 仓位${budget.currentPosition}%/${budget.maxPosition}% · 回撤线${budget.maxDrawdown}%` : '（未设置）'}</summary><p className="macro-muted">只用于提醒，保存在本机。未接入券商账户，系统读取不到真实持仓，也不替你设定回撤承受能力。资金以人民币记录，港股需先折算；满仓 / 清仓仅指策略资金，不含备用金与长期底仓。</p><div className="cycle-budget">{([{ key: 'capital', label: '本策略资金（元）' }, { key: 'currentPosition', label: '当前策略仓位（%）' }, { key: 'maxPosition', label: '策略仓位上限（%）' }, { key: 'maxDrawdown', label: '可接受回撤复核线（%）' }] as const).map(field => <label key={field.key}>{field.label}<input type="number" min="0" max={field.key === 'capital' ? undefined : 100} step="any" value={budget[field.key] ?? ''} onChange={e => updateBudget(field.key, e.target.value)} /></label>)}</div><button type="button" className="tool-btn" onClick={() => commit(local, '策略预算已保存在本机。')}>保存预算</button></details>
        <div className="cycle-toolbar"><p className="macro-muted">先生成证据草稿，再写下你的实际决定。</p><button type="button" className="tool-btn" disabled={loading || !!note.trim()} onClick={generateReviewDraft}>生成复盘草稿</button></div>
        <label className="cycle-note">本次决定与理由<textarea aria-label="本次决定与理由" rows={4} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} placeholder="例如：继续观察；等待市场宽度与估值补齐。若调整仓位，记录触发条件及重新进入条件。" /></label>
        <div className="cycle-checks">{CHECKS.map((text, i) => <label key={text}><input type="checkbox" checked={checks[i]} onChange={e => setChecks(old => old.map((v, j) => i === j ? e.target.checked : v))} />{text}</label>)}</div>
        <button type="button" className="tool-btn tool-btn--primary" disabled={!checks.every(Boolean)} onClick={saveReview}>保存本次复盘</button>
        <div className="cycle-toolbar cycle-history-head"><h4 id="cycle-history-title">复盘记录</h4><div className="cycle-actions"><button type="button" className="tool-btn" onClick={() => download(`牛熊周期备份-${asOf}.json`, local)}>导出备份</button><label className="tool-btn cycle-file">从备份恢复<input type="file" accept="application/json,.json" aria-label="从备份恢复（替换本机记录）" onChange={e => { void restore(e.target.files?.[0]); e.target.value = '' }} /></label></div></div>
        <p className="macro-muted">仅存本浏览器，最多52次；保存时冻结当时证据与规则版本。恢复会替换本机记录，请先导出。</p>
        {marketLogs.length === 0 && <p>尚无复盘记录。完成上面的检查后保存第一条。</p>}
        {marketLogs.map(log => <details key={log.id} className="cycle-log"><summary>{log.savedAt.slice(0, 10)} · {log.state} · {MARKETS.find(m => m.id === log.market)?.label}</summary><p>{log.note}</p><p className="macro-muted">规则 {log.version} · 保存于 {log.savedAt}</p><ul>{log.rows.map(row => <li key={row.id}>{row.name}：{evidenceLabel(row)}（{row.date ?? '缺日期'}）<p>{row.detail}</p></li>)}</ul></details>)}
      </div>}

      {more === 'archive' && <div className="cycle-panel">
        <h3>数据档案与质量（{facts.length}项原值{issues.length ? ` · ${issues.length}条提示` : ''}）</h3>
        <p className="macro-muted">系统每12小时自动采集并按周留档，无需手动填写。<a href={`${import.meta.env.BASE_URL}data/market-cycle-report.json`} target="_blank" rel="noreferrer">自动周报与输入校验指纹</a> · <a href={`${import.meta.env.BASE_URL}data/market-cycle-breadth-history.json`} target="_blank" rel="noreferrer">宽度逐期留档</a></p>
        {issues.length > 0 && <><h4>采集提示</h4><ul className="cycle-issues">{issues.map((issue, i) => <li key={i}>{humanIssue(issue)}</li>)}</ul></>}
        <h4>自动采集原值</h4>
        <div className="cycle-table-wrap ui-table-wrap" role="region" aria-label="自动采集指标" tabIndex={0}><table className="cycle-facts"><thead><tr><th scope="col">指标</th><th scope="col">数值</th><th scope="col">观测日</th><th scope="col">状态</th></tr></thead><tbody>{facts.map(fact => <tr key={`${fact.market}-${fact.metricId}`}><td><a href={fact.source} target="_blank" rel="noreferrer" title={fact.description}>{factLabel(fact.metricId)}</a></td><td>{fact.value.toLocaleString()} {fact.unit === 'z-score' ? '' : fact.unit}</td><td>{fact.observationDate}</td><td>{factUsable(fact, asOf) ? '有效' : '已过期'}{fact.kind !== 'observed' ? ' · 代理' : ''}</td></tr>)}</tbody></table></div>
        <details className="cycle-section"><summary>手动补录或覆盖（可选）</summary><p className="macro-muted">合格自动证据优先，缺失时使用有效人工补录；也可明确选择人工覆盖。每项补录需数值、同一口径的观测日和公开来源，14天后过期。覆盖选择会随本次复盘留档。宽度仅指各指数成分，不代表全A股。</p><div className="cycle-editors">{DIMENSIONS.map(id => <fieldset key={id}><legend>{MANUAL_NAMES[id]}</legend><p className="macro-muted">{collected[id]?.available ? `已有自动证据（${collected[id]?.date}），默认使用，无需填写。` : collected[id] ? '已取得部分自动数据，尚未通过判断门槛；详见上方六维证据。不补录也可继续查看和复盘。' : '暂缺合格自动证据，不要求补录；如有可信数据，可在此补充。'}{manualOnly.includes(id) ? ' 当前已选择人工覆盖，将使用下方数值。' : ''}</p><label>{MANUAL_NAMES[id]}证据模式<select aria-label={`${MANUAL_NAMES[id]}证据模式`} value={manualOnly.includes(id) ? 'manual' : 'auto'} onChange={e => { setManualModes(old => ({ ...old, [market]: e.target.value === 'manual' ? [...new Set([...manualOnly, id])] : manualOnly.filter(x => x !== id) })); setChecks(CHECKS.map(() => false)) }}><option value="auto">自动优先，人工补缺</option><option value="manual">本次使用人工覆盖</option></select></label>{manualFields(id, market).map(field => <label key={field.key}>{field.label}<input type="number" step="any" min={field.min} max={field.max} value={manual[id]?.values[field.key] ?? ''} onChange={e => { const values = { ...manual[id]?.values }; if (e.target.value === '') delete values[field.key]; else values[field.key] = Number(e.target.value); updateObservation(id, { values }) }} /></label>)}<label>{MANUAL_NAMES[id]}观测日期<input type="date" max={asOf} value={manual[id]?.date ?? ''} onChange={e => updateObservation(id, { date: e.target.value })} /></label><label>{MANUAL_NAMES[id]}来源链接<input type="url" placeholder="https://" value={manual[id]?.source ?? ''} onChange={e => updateObservation(id, { source: e.target.value })} /></label></fieldset>)}</div><button type="button" className="tool-btn" onClick={() => commit(local, '补录已保存在本机；不完整或过期项目仍不计票。')}>保存补录</button></details>
      </div>}

      {more === 'backtest' && <div className="cycle-panel cycle-insample">
        <p className="cycle-insample__banner"><strong>与上方观察结论分开看。</strong>这里只回测「连续两周收于20周线下 → 趋势防守」这一条规则，而且是样本内；不代表上方六维结论、其余五个维度或组合状态被检验过。</p>
        <CycleBacktest market={market} />
      </div>}

      {more === 'rules' && <div className="cycle-panel cycle-rules-text"><h3>规则、来源与适用边界</h3><p>规则版本 {RULE_VERSION.match(/-v(\d+(?:\.\d+)*)/)?.[1] ?? RULE_VERSION}。六维等权，技术只算一维。底部需3维极端且无风险；右侧需至少4维支持、技术向上且无风险；不足4维不提高风险；趋势破位独立复核。所有门槛均为研究假设。其中「连续两周收于20周线下 → 趋势防守」已在五个指数的历史周线上做过样本内回测（含成本敏感性，见「回测（样本内）」）；其余维度与组合状态尚未回测，也都没有样本外验证；输出是观察状态，不是牛熊概率。</p><p>周线 / 月线MACD(12,26,9)以SMA初始化EMA，柱=DIF−DEA；RSI(14)使用Wilder平滑；BOLL(20,2)使用总体标准差。只采用完成K线，保留至少60个月预热。放量与带宽不单独预测方向，顶部背离尚不自动识别。</p><p>美股（标普500、纳指100）：估值用History of Market自算FY1/FY2混合Forward PE（日频按周取末值，自2026-08-05；终端授权序列已停发）的近5年分位（需≥200个周度点，届时才计票）；资金用指数自身完整周成交量与FINRA客户现金÷保证金债务的历史分位（全美券商口径）；流动性维度换成芝加哥联储金融条件指数NFCI；第六维为VIX与美债10年利率；成分股宽度尚未采集（缺当期成分名单与逐股日线）。</p><p>A股ERP需固定PE、10年国债与历史窗口。港股使用官方同口径五年月末PE分位，按盈利收益率（E/P）排序：全为盈利月份时与PE分位一致，指数整体亏损的月份视为比任何盈利月份更贵，不删除样本；盈利依据最新年度业绩，不标作TTM。A股融资占比以沪深交易所官方融资买入额之和为分子、同日沪深A股及上市基金成交额为分母（不含北交所，非融资标的内部口径），并与相同范围的53周成交额历史配对。港股指数成交额与全市场成交额严格区分；恒指官方日报仅开放约1–2个月，52周基准由当前成分逐股成交额加总，且完整周须与官方日报逐日吻合才发布。宽度需当期名单及95%覆盖门禁；上市不足220个交易日、尚无MA200的次新股移出分母（最多占成分10%）。海外维度仅为利率与VIX代理，不使用固定60%～70%权重。</p><p>M1−M2只使用2025年后新口径；宏观快照没有完整原始发布日期，当前观察读数不用于历史交易回测。港股国内宏观与南向资金存在相关性，六票不等于六个独立证据。</p><p>卡片里的长历史走势（ERP 5年窗口、融资占比2010起、M1−M2 2008起、恒指官方月末PE、FINRA、NFCI、VIX、宽度留档）只展示原始读数与现行规则已有的参考线，不按现行规则回算历史状态，也不叠加之后的价格或收益。</p><p><a href="https://www.pbc.gov.cn/en/3688247/3688978/3709137/5838983/index.html" target="_blank" rel="noreferrer">人民银行M1口径说明</a> · <a href="https://www.bollingerbands.com/bollinger-band-rules" target="_blank" rel="noreferrer">布林带官方使用规则</a> · <a href="https://www.cboe.com/tradable_products/vix/" target="_blank" rel="noreferrer">Cboe VIX说明</a></p><p>本面板仅供研究参考，不构成个人投资建议。</p></div>}
    </section>
    </>}
  </section>
}
