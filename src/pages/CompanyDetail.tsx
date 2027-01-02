import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Details } from '../components/ui/Details'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, ArrowRight, BarChart3, BookOpen, BookOpenCheck, Building2, Calculator, CalendarClock, CandlestickChart, CheckCircle2, ChevronRight,
  ClipboardCheck, ExternalLink, FileSearch, Gauge, History, Info, Landmark, Layers, LineChart, ListChecks, MessagesSquare, Scale, ShieldAlert, ShieldCheck, Sprout, Table2, Target, TrendingUp, Users,
} from 'lucide-react'
import { loadCompanyListResult, useCompanyDetailCompanies, useCompanyDetailLynch, lynchFor, Market } from '../data/companies'
import { recentReviewOf } from '../data/recentReview'
import { shortVerdictDetails } from '../data/plainLead'
import { usePageSeo } from '../components/RouteSeo'
import { ratingConflict } from '../features/research/rating'
import { useThemeResearchRating } from '../features/research/companyRatings'
import ResearchNotice from '../components/research/ResearchNotice'
import CompanyDetailHeader, { CompanyValuationBasis, type CompanyDetailHeaderProps } from '../components/research/CompanyDetailHeader'
import CompanyFold from '../components/research/CompanyFold'
import CompanyTabs, { COMPANY_TABS, tabButtonId, type CompanyTabId } from '../components/research/CompanyTabs'
import SignalStrip from '../components/research/SignalStrip'
import { reportUnread } from '../components/research/companyHero'
import { figuresHeading, keyFigures } from '../components/research/keyFigures'
import { usePrintAll, useCompanyTabs } from '../components/research/useCompanyTabs'
import CompanyRatings, { hasCompanyRatings } from '../components/research/CompanyRatings'
import { ResearchBrief } from '../features/research-hub/ResearchBrief'
import { FinancialHistory } from '../features/research-hub/FinancialHistory.tsx'
import { EarningsTrack } from '../features/research-hub/EarningsTrack.tsx'
import { CompanySources } from '../features/research-hub/CompanySources.tsx'
import KeyMetricsTable from '../components/research/KeyMetricsTable'
import SecurityUnit from '../components/research/SecurityUnit'
import { lynchPeAsOfLabel } from '../components/research/LynchMetrics'
import { isPausedScenarioChange, noteSourceLabel, pickScenarioTriple, oneSetLabel, researchSourceLabel, resolveHeaderScenarioBundle, resolvePageScenarios, sameModelSet, scenarioModelConflict } from '../components/research/scenarioPrices'
import { plainDiscipline } from '../components/research/plainDiscipline'
import { noteMethodLabel, noteOverrideFor } from '../data/noteOverrides'
import { collectTocItems, CompanyDetailToc, type TocItem } from '../components/research/CompanyDetailToc'
import { toneOf } from '../data/notionNotes'
import { CN_REPORT } from '../data/cnReassessment'
import { SP500_REPORT } from '../data/sp500Reassessment'
import { useCandidates } from '../features/candidates/useCandidates'
import { findCandidate, latestDecision } from '../features/candidates/store'
import { useToolSources } from '../features/candidates/useToolSources'
import { companySignals } from '../features/signals/companySignals'
import { outdatedReason, STALE_LABEL, researchDateOf } from '../features/signals/reportFreshness'
import { useReportDates } from '../features/signals/useReportDates'
import { autoDcfExclusion } from '../features/dcf/participation'
import { ReportFreshnessNotice } from '../components/research/HeaderStatus'
import { ROLE_LABEL, valuationRoles } from '../components/research/valuationRoles'
import { ownStage, researchStage } from '../features/signals/maturity'
import { autoDcfOf, dcfOf, toolProgress } from '../features/candidates/links'
import SignalSummary from '../components/SignalSummary'
import { localDay } from '../components/DecisionDialog'
import { priceAnchorAge } from '../features/dcf/priceAnchor'
import { buildDcfLink, dcfMarketOf } from '../features/dcf'
import QuickDcf from '../components/QuickDcf'
import { CompanyValuationDetail } from '../features/company-valuation/CompanyValuation'
import { STATUS_LABEL, valuationReliability } from '../features/company-valuation/model'
import { companyDraft } from '../features/comprehensive-valuation/draft'
import { companyValuationSources } from '../features/valuation-reconcile/sources'
import { GRADE_LABEL, reconcileValuations } from '../features/valuation-reconcile/reconcile'
import ReconcileCard from '../features/valuation-reconcile/ReconcileCard'
import { displayMissing } from '../utils/format'
import { scenarioPriceText, type ScenarioPrice } from '../data/scenarioPrice'
import { scrubMissing } from '../utils/scrubMissing'
import { Card, EmptyState, Page, TableWrap } from '../components/ui'
import CompanyChartSection from '../features/company-chart/CompanyChartSection'
import { useEarningsCalendar } from '../features/earnings/loadCalendar'
import { TIME_LABEL } from '../features/earnings/model'
import { nextCompanyEvent } from '../features/earnings/nextCompanyEvent'
import '../styles/research.css'
import '../styles/company-detail.css'
import '../styles/company-outline.css'
import '../styles/refine.css'
import '../styles/invest-company-refine.css'

const MARKETS: readonly Market[] = ['us', 'cn', 'hk', 'adr', 'ndx']
const isMarket = (m: string | undefined): m is Market => !!m && (MARKETS as readonly string[]).includes(m)

/** 折叠行上的一句：缺数据的占位不当作结论 */
const brief = (...parts: (string | false | null | undefined)[]): string | undefined => {
  // 前面几段自带的句号先去掉，免得拼出「。；」
  const text = parts.filter((p): p is string => !!p && !/\[MISSING\]/.test(p)).map((p, i, all) => (i < all.length - 1 ? p.replace(/[。；]+$/, '') : p)).join('；')
  return text || undefined
}

/** 表里每格都写「（估值初稿）」太挤：格子里去掉，表下面统一说一次 */
const noDraft = (text: string): string => text.replace(/（(?:估值初稿|旧情景)[^）]*）$/, '')

const US_MARKETS: Market[] = ['us', 'adr', 'ndx']
const confirmedText = (c: boolean | null): string => (c === true ? '已确认' : c === false ? '预估' : '确认未知')

export default function CompanyDetail(): JSX.Element {
  const { market, code } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  // 未知市场不回退美股；Router 已解码 code，不再 decodeURIComponent（`%25` 会解出 `%` 并抛 URIError）
  const validMarket = isMarket(market)
  const mk: Market = validMarket ? market : 'us'
  const { list, loading, failed, partial, retry } = useCompanyDetailCompanies(mk, validMarket, code)
  const { data: lynchAll, loading: lynchLoading, failed: lynchFailed } = useCompanyDetailLynch(mk, validMarket, code)
  const company = validMarket && code ? list.find(c => c.code === code) : undefined
  // 美股代码写在了别的美股分类下（如 /us/TSM，实际在 adr）：找得到就换到对的地址
  const missing = validMarket && !!code && !company && !loading && !failed && !partial
  useEffect(() => {
    if (!missing || !code || !US_MARKETS.includes(mk)) return
    let alive = true
    void (async () => {
      for (const other of US_MARKETS.filter(m => m !== mk)) {
        const found = await loadCompanyListResult(other).then(r => r.list.find(c => c.code.toUpperCase() === code.toUpperCase()), () => undefined)
        if (!alive) return
        if (found) { navigate(`/research-notes/${other}/${encodeURIComponent(found.code)}`, { replace: true }); return }
      }
    })()
    return () => { alive = false }
  }, [missing, code, mk, navigate])
  // 部分数据下切换公司（同一路由组件不会重新挂载）时自动重试一次，恢复后同一 SPA 可找回
  const prevCode = useRef(code)
  useEffect(() => {
    if (prevCode.current === code) return
    prevCode.current = code
    if (validMarket && partial) retry()
  }, [code, validMarket, partial, retry])
  const cand = useCandidates(true)
  const tools = useToolSources()
  // 财报前瞻：模块级缓存，公司之间切换不重复请求；读不到就不显示徽章
  const { cal: earningsCal } = useEarningsCalendar()
  const reportDates = useReportDates(localDay())
  usePageSeo(company ? `${company.name}（${company.code}）研究笔记` : undefined, company ? `${company.name}（${company.code}）：${company.plainLead ?? company.headline}`.slice(0, 160) : undefined)

  // 主题研究库对同一家的评级：与公司库倾向相反时在「说法不一样」里标出，以公司库为准
  const themeRating = useThemeResearchRating(company)
  const mainRef = useRef<HTMLDivElement>(null)
  const [tocItems, setTocItems] = useState<TocItem[]>([])
  useLayoutEffect(() => {
    setTocItems(collectTocItems(mainRef.current))
  }, [company, lynchAll, lynchLoading, lynchFailed])
  const { tab, selectTab, goTo, depth } = useCompanyTabs(mainRef, !!company)
  usePrintAll(mainRef)
  // 展开后才读的内容与各节回报的一句话，都按公司记，换公司不串
  const companyKey = `${mk}:${code ?? ''}`
  const [ratingsOpen, setRatingsOpen] = useState('')
  const [earningsLine, setEarningsLine] = useState({ key: '', text: '' })
  const [historyLine, setHistoryLine] = useState({ key: '', text: '' })
  const onEarningsSummary = useCallback((text: string) => setEarningsLine({ key: companyKey, text }), [companyKey])
  const onHistorySummary = useCallback((text: string) => setHistoryLine({ key: companyKey, text }), [companyKey])
  // 页内 # 链接统一走标签切换；带修饰键的点击照浏览器默认
  const onAnchorClick = (e: React.MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const href = (e.target as Element).closest?.('a')?.getAttribute('href')
    if (!href?.startsWith('#') || href.length < 2) return
    e.preventDefault()
    goTo(href.slice(1))
  }

  const row = (text: string, key: number, warn = false): JSX.Element => (
    <div key={key} className={warn ? 'rn-check is-warn' : 'rn-check'}>
      {warn ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
      <span>{displayMissing(text)}</span>
    </div>
  )

  const DataTable = ({ label, heads, rows, stack }: { label: string; heads?: string[]; rows: React.ReactNode[][]; /** 手机上怎么叠成小卡片，见 invest-company-refine.css 的 .cd-stack */ stack: 'seg' | 'scen5' | 'scen4' | 'pair' }): JSX.Element => (
    <TableWrap label={label} className={`cd-stack cd-stack--${stack}`}>
      <table className="ui-table rn-table rn-table--top">
        {heads && <thead><tr>{heads.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>}
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{scrubMissing(c)}</td>)}</tr>)}</tbody>
      </table>
    </TableWrap>
  )

  const fromList = typeof (location.state as { from?: unknown } | null)?.from === 'string'
    && (location.state as { from: string }).from.startsWith('/research-notes')
    ? (location.state as { from: string }).from
    : null
  const backTo = fromList ?? `/research-notes?tab=companies&m=${mk}`
  const back = (
    <Link
      to={backTo}
      onClick={e => {
        // 从列表进来：优先 history 返回（保留滚动）；否则落到带原筛选的列表 URL
        if (fromList && window.history.state && window.history.state.idx > depth) {
          e.preventDefault()
          navigate(-1 - depth)
        }
      }}
      className="rn-back"
    >
      <ArrowLeft size={14} aria-hidden="true" /> 返回公司研究
    </Link>
  )

  if (!company) {
    const state = !validMarket ? 'invalid' : loading ? 'loading' : failed ? 'failed' : partial ? 'partial' : 'missing'
    if (state === 'loading') {
      return (
        <Page variant="reading" title="公司研究" className="rf">
          {back}
          <div className="rn-detail-skel" role="status" aria-busy="true" aria-label="正在加载公司研究">
            <div className="skeleton-line rn-detail-skel__title" />
            <div className="skeleton-line rn-detail-skel__meta" />
            <div className="skeleton-line rn-detail-skel__line" />
            <div className="skeleton-line rn-detail-skel__line" />
            <div className="skeleton-line rn-detail-skel__line rn-detail-skel__line--short" />
            <div className="skeleton-line rn-detail-skel__block" />
            <div className="skeleton-line rn-detail-skel__block" />
          </div>
        </Page>
      )
    }
    const title = { invalid: '无效的公司地址', failed: '公司数据加载失败', partial: '部分公司数据暂不可用', missing: '未找到该公司' }[state]
    return (
      <Page variant="reading" title={state === 'invalid' || state === 'missing' ? title : '公司研究'} className="rf">
        {back}
        <EmptyState
          title={title}
          action={state === 'partial' || state === 'failed'
            ? <button type="button" className="tool-btn tool-btn--primary" onClick={retry}>重试</button>
            : undefined}
        >
          {state === 'invalid' ? `市场「${market ?? ''}」不在公司库中（可用：标普500 us、沪深 cn、港股 hk、美股非标普 adr、纳指100 ndx）。`
            : state === 'failed' ? '网络中断或页面已更新，可重试；仍失败请刷新页面。'
            : state === 'partial' ? '程序化补全的公司数据这次没有取到，手工研究页仍可打开。这家公司可能在暂未加载的数据里，不代表公司库中没有它；请稍后重试。'
            : '该公司还没有整理进公司库。'}
        </EmptyState>
      </Page>
    )
  }

  // 专题笔记覆盖（scripts/build-note-overrides.py → src/data/noteOverrides.json）：有评级时页面评级、情景卡与信号表都按笔记
  const note = noteOverrideFor(company.market, company.code)
  const rating = note?.rating ?? company.rating
  const ratingNote = note?.rating ? noteMethodLabel(note) : undefined
  const tone = toneOf(rating)
  const earningsNext = nextCompanyEvent(earningsCal, company.market, company.code)

  // ── 按“最终返回标准”整理：三情景表、买入纪律、完整度 ──
  const nums = (t: string): number[] => (t.match(/[\d,]+(?:\.\d+)?/g) || []).map(x => Number(x.replace(/,/g, ''))).filter(n => !Number.isNaN(n))
  // 存档仍显示在指标表，但不能自动回填已经撤回的情景与纪律。
  const activeMetrics = company.metrics.filter(([label]) => !label.startsWith('上轮'))
  const metric = (re: RegExp): string | undefined => activeMetrics.find(([l]) => re.test(l))?.[1]
  const priceText = metric(/价格锚点|收盘价|现价|9\/18 收盘/)
  const price = company.marketRefresh?.tradability === 'unverified' ? undefined : company.marketRefresh?.price ?? (priceText ? nums(priceText)[0] : undefined)
  const priceAge = priceAnchorAge(company.marketRefresh?.priceDate || priceText)
  const quoteCurrency = company.marketRefresh?.currency
  const dcfPrice = quoteCurrency && quoteCurrency !== dcfMarketOf(mk).currency ? undefined : price
  const scenText = metric(/Bear \/ Base \/ Bull/)
  const scenNums = scenText && !/市值/.test(scenText) ? nums(scenText) : []
  const scenRows: [string, string, string, string][] | null = scenNums.length === 3
    ? (['悲观', '基准', '乐观'] as const).map((n, i) => {
        const v = scenNums[i]
        const pct = price && v > price * 0.1 && v < price * 10 ? `${v >= price ? '+' : ''}${((v / price - 1) * 100).toFixed(1)}%` : '—'
        const trigger = n === '悲观' ? '盈利下修或估值压缩' : n === '基准' ? '正常兑现路径' : '增长/利润率超预期'
        return [n, v.toLocaleString(), pct, trigger] as [string, string, string, string]
      })
    : null
  // 指标「Bear / Base / Bull」拆出的三个数：原文不写币种，按本市场报价币种理解（与情景表同口径）
  const scenRowScenarios: { name: string; price: ScenarioPrice }[] | undefined = scenRows
    ? scenRows.map(([name], i) => ({ name, price: { status: 'ok', value: scenNums[i], currency: null, fmt: { sym: 'none', group: true } } }))
    : undefined
  // 原研究日期：asOf 里混有行情、核验、财务截至等日期，统一由 researchDateOf 识别；没有研究日或定价日时保持缺失
  const researchDate = researchDateOf(company.marketRefresh?.originalAsOf ?? company.asOf)
  const scenarioAsOf = researchDate?.date
  const freshness = reportDates.of(company)
  const firstCoverage = company.researchReport?.startsWith('research/coverage-2026-12-17/')
  const cnRevalued = company.researchReport?.startsWith('research/cn-valuation-2026-12-')
  const researchScenarios = company.scenarios ?? scenRowScenarios
  // 综合估值与研究情景三档相同：全页按一套展示，用同一个名称
  const oneSet = sameModelSet({ valuation: company.valuation, scenarios: company.scenarios, scenRows, currency: quoteCurrency || company.marketRefresh?.currency })
  const researchLabel = (oneSet ? oneSetLabel : researchSourceLabel)(scenarioAsOf)
  // 页面下方唯一一套情景：专题笔记给了情景价时用笔记三档（与头部情景卡同一套），原研究情景只留一行披露
  const pageScen = resolvePageScenarios({ note, research: researchScenarios, researchAsOf: scenarioAsOf, currency: quoteCurrency || company.marketRefresh?.currency, oneSet })
  // 研究早于最近财报：评级与情景各按自己的来源（原研究或专题笔记）判断，过期的只展示、不计方向
  const outdated = {
    rating: outdatedReason(freshness, note?.rating ? note.noteDate : undefined),
    scenario: outdatedReason(freshness, pageScen.source === 'note' ? pageScen.asOf : undefined),
  }
  const researchOutdated = outdatedReason(freshness)
  const pool = [...company.next, ...company.thesis, ...company.risk, ...activeMetrics.map(([l, v]) => `${l}：${v}`)]
  const pick = (re: RegExp): string | undefined => pool.find(t => re.test(t))
  const dz = company.discipline
  // 旧情景停用以后，照旧价位写的买卖线也不能再当真
  const paused = !!company.scenarios?.some(x => isPausedScenarioChange(x.change))
  const discipline: [string, string | undefined][] = paused ? [
    ['多便宜才考虑', '旧估价已经停用，等按最新财报重新算'],
    ['什么时候再看', '按最新财报重新算完以后'],
    ['什么时候卖', undefined],
    ['什么情况说明看错了', plainDiscipline('invalid', dz?.invalid) || company.risk.find(t => /证伪|失效|跌破|连续|低于|恶化/.test(t)) || company.risk[0]],
    ['放多少钱', undefined],
  ] : [
    ['多便宜才考虑', plainDiscipline('zone', dz?.zone) || pick(/买入区|买入观察|观察买入|买入区间|首次关注|重仓区|核心买入/)],
    ['什么时候再看', plainDiscipline('add', dz?.add) || pick(/确认加仓|加仓|突破|确认.{0,6}(后|才)/)],
    ['什么时候卖', plainDiscipline('trim', dz?.trim) || pick(/减仓|止盈|兑现|卖出区|首减/)],
    ['什么情况说明看错了', plainDiscipline('invalid', dz?.invalid) || company.risk.find(t => /证伪|失效|跌破|连续|低于|恶化/.test(t)) || company.risk[0]],
    ['放多少钱', plainDiscipline('position', dz?.position) || pick(/仓位|建议仓位|不超过|上限/)],
  ]
  // 缺项时按研究标准补默认条款，并明确标注（不冒充公司专属结论）
  // 用 pageScen（已剥离暂停存档），避免把「待重估」极端乐观价写进默认减仓条款
  const bullScenario = pageScen.scenarios?.find(x => x.name === '乐观' || x.name === '牛市') ?? pageScen.scenarios?.[2]
  const bullOk = bullScenario?.price.status === 'ok' ? scenarioPriceText(bullScenario.price) : undefined
  const bullPrice = bullOk || (!pageScen.scenarios?.length && scenRows ? `${scenRows[2][1]}` : undefined)
  const std = '（默认做法）'
  if (!discipline[2][1] && !paused) discipline[2][1] = `${bullPrice ? `涨到接近乐观价 ${bullPrice}，或者` : ''}赚的钱不再变多时，分批卖${std}`
  if (!discipline[4][1] && /观察|回避|暂不|等待|不追|谨慎/.test(rating)) discipline[4][1] = `先放观察名单，不买${std}`
  const disciplineFilled = discipline.filter(d => d[1]).length
  const completeness: [string, boolean][] = [
    ['公司简介', !!company.profile],
    ['业务分布', !!company.segments],
    ['优缺点', !!company.pros && !!company.cons],
    ['行业趋势', !!company.industry],
    ['结论卡', !!company.rating && !!company.headline],
    ['关键指标', company.metrics.length > 0],
    ['增长与护城河', company.thesis.length > 0 && (!!company.moat || company.thesis.length >= 3)],
    ['三情景表', !!scenRows || !!company.scenarios],
    ['买入纪律', disciplineFilled >= 3],
    ['风险与证伪', company.risk.length > 0],
    ['多空交锋', !!company.bullBear],
    ['口径说明', !!company.asOf],
    ['验证日历', company.next.length > 0 || !!company.calendar],
  ]
  const done = completeness.filter(c => c[1]).length
  const candItem = findCandidate(cand.items, company)
  const lastDecision = candItem && latestDecision(candItem)
  const lynchInfo = lynchFor(lynchAll, company)
  const lynchStatus = lynchLoading ? 'loading' : lynchFailed ? 'failed' : 'ready'
  const dcfSummary = dcfOf(company.market, company.code, tools)
  const signals = companySignals({
    rating,
    ratingNote,
    price,
    priceDate: priceAge?.date,
    priceStale: priceAge?.stale,
    scenarios: pageScen.scenarios,
    dcf: dcfSummary,
    lynch: lynchInfo && { type: lynchInfo.t, attention: lynchInfo.r, moat: lynchInfo.m ? `护城河财务证据 ${lynchInfo.m.s}/${lynchInfo.m.n} 项通过` : undefined },
    lynchStatus,
    outdated,
    decision: lastDecision && { action: lastDecision.action, nextCheck: lastDecision.nextCheck, count: candItem?.decisions?.length ?? 0 },
    today: localDay(),
  })
  const pending = (label: string): JSX.Element => (
    <span className="rn-pending">待补充{label}（可在 Notion 原页查看）</span>
  )

  // 头部可能用综合估值，信号表 / K 线 / 研究价位刻度用原研究情景：两套方向相反时进「说法不一样」（专题笔记覆盖时两处同一套，不会触发）
  const headerBundle = resolveHeaderScenarioBundle({
    valuation: company.valuation,
    marketRefresh: company.marketRefresh,
    price,
    currency: quoteCurrency || company.marketRefresh?.currency,
    scenarios: company.scenarios,
    scenRows,
    researchAsOf: scenarioAsOf,
    note,
    companyRating: company.libraryRating ?? company.rating,
  })
  const modelConflict = outdated.scenario ? undefined : scenarioModelConflict({
    bundle: headerBundle,
    // 与信号表 / K 线同一套 pageScen（暂停情景已剥离），勿回读 company.scenarios 极端存档
    research: pickScenarioTriple(pageScen.scenarios, null, quoteCurrency || company.marketRefresh?.currency),
    researchPrice: price,
    researchLabel: pageScen.label,
  })
  // 估值对账（TODO 4.1）：研究三情景 / 自动 DCF / 本人 DCF / 工作台 / 综合草稿，方向相反时进「说法不一样」
  const today = localDay()
  const autoDcf = autoDcfOf(company.market, company.code, tools)
  const progress = toolProgress(company.market, company.code, tools)
  const refreshedQuote = company.marketRefresh?.tradability === 'unverified' ? undefined : company.marketRefresh
  const reliability = company.valuation ? valuationReliability(company.valuation, refreshedQuote) : null
  const draft = typeof window !== 'undefined' ? companyDraft(company.market, company.code) : null
  // 与信号汇总同一条规则：自动 DCF 不参与、或研究三情景早于财报时，对账表仍列出但不计权、不算方向
  const dcfExcluded = autoDcfExclusion(dcfSummary)
  const valuationReconcile = reconcileValuations(
    companyValuationSources({
      company: { name: company.name, code: company.code },
      valuation: company.valuation,
      valuationUnreliable: reliability && !reliability.ok ? reliability.reasons.map(r => r.short).join('、') : null,
      scenarios: pageScen.scenarios,
      scenariosAsOf: pageScen.asOf,
      scenariosKind: pageScen.source === 'note' ? 'note-scenarios' : 'research-scenarios',
      scenariosDetail: pageScen.bar ? `2:1 研究门槛 ${pageScen.bar}` : undefined,
      scenariosSameAsValuation: oneSet && pageScen.source === 'research',
      autoDcf,
      dcfRecord: progress.dcf ? { price: progress.dcf.price, currency: progress.dcf.currency, savedAt: progress.dcf.savedAt } : undefined,
      workbench: progress.valuation,
      draft,
    }).map(s => (
      s.kind === 'dcf-auto' && dcfExcluded ? { ...s, unreliable: `不参与（${dcfExcluded.short}）` }
        : (s.kind === 'research-scenarios' || s.kind === 'note-scenarios') && outdated.scenario ? { ...s, unreliable: `不参与（${outdated.scenario}）` }
          // 综合估值沿用原研究的倍数或盈利假设：原研究过期时一样不计权
          : s.kind === 'research-valuation' && researchOutdated ? { ...s, unreliable: `不参与（${researchOutdated}）` }
          : s)),
    { price, currency: quoteCurrency || company.marketRefresh?.currency || company.valuation?.currency || null, today },
  )
  const reconcileConflict = valuationReconcile.grade === 'conflict' || valuationReconcile.grade === 'wide'
    ? valuationReconcile.summary
    : undefined

  // 公司库评级早于财报时，与主题研究库的倾向不同只作披露，不算分歧
  const themeConflict = ratingConflict(rating, themeRating)?.message
  const signalDisclosures = [pageScen.originalLine, outdated.rating && themeConflict && `${themeConflict}；公司库评级早于最近财报，不算说法不一样`].filter((x): x is string => !!x)

  const extraConflicts = [modelConflict, reconcileConflict, outdated.rating ? undefined : themeConflict].filter((x): x is string => !!x)
  const conflictCount = signals.conflicts.length + extraConflicts.length
  const roles = valuationRoles({
    bundle: headerBundle, valuation: company.valuation, page: pageScen, price,
    currency: quoteCurrency || company.marketRefresh?.currency, dcf: dcfSummary, freshness,
  })
  const verdict = company.plainLead || !researchOutdated ? shortVerdictDetails(company) : undefined
  const reviewedWait = !!verdict && /^(先不买|先不碰)/.test(verdict.text)
    && (!!company.evidenceReview || !!company.reviewed || !!recentReviewOf(company))
  const headerProps: CompanyDetailHeaderProps = {
    market: company.market,
    name: company.name,
    code: company.code,
    sector: company.sector,
    region: company.region,
    theme: company.theme,
    rating,
    note,
    companyRating: company.libraryRating ?? company.rating,
    ratingTone: tone,
    price,
    // 研究早于最近财报的，三档价也旧了，不拿来下结论（粗算和 12 月看过的除外）
    verdict: verdict?.text,
    verdictDrop: verdict?.drop,
    unverified: company.marketRefresh?.tradability === 'unverified',
    currency: quoteCurrency || company.marketRefresh?.currency,
    scenarios: company.scenarios,
    scenRows,
    valuation: company.valuation,
    marketRefresh: company.marketRefresh,
    isCandidate: !!candItem,
    onToggleCandidate: () => cand.toggle(company.market, company.code),
    candidateLink: cand.localError
      ? <span className="cd-actions__primary"><span role="alert" className="rn-warn-text">{cand.localError}</span><button type="button" className="rf-btn" onClick={cand.retryLocal}>重试本机保存</button></span>
      : lastDecision
        ? <span className="cd-actions__primary"><Link to="/candidates" className="rn-cand">✓ 已候选 · 决策记录 {candItem?.decisions?.length} 条 · 下次检查 {lastDecision.nextCheck}</Link></span>
        : undefined,
    valuationHref: `/valuation?market=${mk === 'adr' || mk === 'ndx' ? 'us' : mk}&code=${encodeURIComponent(company.code)}`,
    dcfHref: buildDcfLink({ company: company.name, code: company.code, researchMarket: mk, price: dcfPrice, priceDate: priceAge?.date }),
    notesHref: `/research-notes/company/${mk}/${encodeURIComponent(company.code)}/notes`,
    back,
    researchTag: !company.auto ? undefined : company.thesisSource && !company.reviewed ? '初筛研究' : company.reviewed ? '程序化研究，已人工复核' : '程序化研究，未复核',
    freshness,
    freshnessStatus: reportDates.status,
    freshnessNotice: <ReportFreshnessNotice freshness={freshness} status={reportDates.status} />,
    valuationRoles: roles,
    metaDates: {
      priceDate: company.marketRefresh?.priceDate || priceAge?.date,
      checkedAt: company.marketRefresh?.checkedAt,
      scenarioAsOf,
      researchAsOf: scenarioAsOf,
      researchBasis: researchDate?.basis,
      priceAgeDays: priceAge?.days,
      priceAgeStale: priceAge?.stale,
    },
    nextReport: earningsNext ? {
      label: earningsNext.dateSource === 'hkex' ? '业绩董事会会议' : '下次财报',
      date: earningsNext.date,
      status: confirmedText(earningsNext.confirmed),
      detail: [
        earningsNext.time !== 'unknown' && TIME_LABEL[earningsNext.time],
        earningsNext.asOf && `${earningsNext.carried ? '沿用' : '数据截至'} ${earningsNext.asOf.slice(0, 10)}`,
      ].filter(Boolean).join(' · ') || undefined,
      source: `日期来源：${earningsCal?.sources[earningsNext.dateSource]?.label ?? earningsNext.dateSource}`,
    } : undefined,
  }

  const figures = keyFigures(activeMetrics, company.market)
  const heading = figuresHeading(figures)
  const oldTag = researchOutdated && researchDate ? `财报前的研究 · ${researchDate.date}` : undefined
  // 旧情景已停用时，结论里的赔率与价位也是旧的，要当面写明
  // 大白话结论用的是电脑按最新财报粗算的价，不是财报前的旧研究
  const headlineTag = company.plainLeadAt ? `电脑粗算，还没仔细看过 · 用到 ${company.plainLeadAt} 的财报` : oldTag ?? (paused ? `旧情景已停用，文中赔率与价位待重估${researchDate ? ` · ${researchDate.date}` : ''}` : undefined)
  const bulls = [company.bullBear?.bull, ...(company.pros ?? [])].filter((t, i, all): t is string => !!brief(t) && all.indexOf(t) === i).slice(0, 3)
  // 「推翻条件」是假设，不加前缀会被读成已经发生
  const wrongIf = brief(discipline[3][1]) && `要是出现这个，就说明看错了：${discipline[3][1]}`
  const bears = [company.bullBear?.bear, company.cons?.[0], wrongIf, ...company.risk].filter((t, i, all): t is string => !!brief(t) && all.indexOf(t) === i).slice(0, 3)
  const triple = pickScenarioTriple(pageScen.scenarios, null, quoteCurrency || company.marketRefresh?.currency)
  const tripleText = [['悲观', triple.bear], ['基准', triple.base], ['乐观', triple.bull]]
    .map(([n, e]) => e && typeof e !== 'string' && e.parsed.kind !== 'none' ? `${n} ${e.display}` : '').filter(Boolean).join(' / ')
  const scenarioLine = tripleText ? `${tripleText}${outdated.scenario ? '，财报前' : ''}${company.valuation?.value?.kind === 'undated' && oneSet && pageScen.source === 'research' ? '，没有兑现日' : ''}` : paused ? '旧情景待重估，已暂停使用' : '没有可用的情景价'
  const lead = roles[0]
  // 没有兑现日、财报日期没读到时，标题行和信号格都不能把价差当结论
  const undated = company.valuation?.value?.kind === 'undated'
  const unread = reportUnread(freshness, reportDates.status)
  const caution = {
    rating: unread ? '财报日期没读到' : undefined,
    scenario: [undated && oneSet && pageScen.source === 'research' && '没有兑现日，只作参考', unread && '财报日期没读到'].filter(Boolean).join('；') || undefined,
  }
  const leadLimit = undated && lead?.key === 'valuation' ? '没有兑现日，不和现价比' : unread ? '财报日期没读到，只作参考' : lead?.gap
  const rolesLine = lead ? `${ROLE_LABEL[lead.role]}：${lead.label.split(' · ')[0]}${lead.base ? `，基准 ${lead.base}` : ''}${leadLimit ? `，${leadLimit}` : ''}` : '没有可用的估值；行情、研究与核验日期'
  const v = company.valuation
  const sameSet = oneSet && pageScen.source === 'research'
  const valuationLine = !v ? '尚未加载综合估值记录' : sameSet && v.value ? '就是上面好、中、坏三档，点开看用的数和来源' : v.value
    ? `${v.value.primaryMethod}，低 / 基准 / 高 ${[v.value.low, v.value.base, v.value.high].map(n => n.toLocaleString('en-US', { maximumFractionDigits: 2 })).join(' / ')} ${v.currency}${reliability && !reliability.ok ? '，待核' : researchOutdated ? '，假设来自财报前' : ''}${v.value.kind === 'undated' ? '，没有兑现日' : ''}`
    : `${STATUS_LABEL[v.status]}，暂不给数值估值`
  const dcfLine = dcfSummary?.price != null
    ? `${dcfSummary.source === 'mine' ? '本人' : '自动'} DCF ${dcfSummary.currency ?? ''} ${dcfSummary.price.toFixed(2)}${dcfExcluded ? `，不参与（${dcfExcluded.short}）` : ''}；填七项算自己的合理价`
    : '填七项，算自己的合理价和安全边际'
  const lynchHidden = (company.market === 'hk' || company.market === 'adr') && !!company.researchReport
  const lynchLine = lynchInfo ? `${lynchInfo.t}，同类关注度${lynchInfo.r}${lynchInfo.m ? `，${lynchInfo.m.l}` : ''}` : lynchStatus === 'loading' ? '分类数据加载中' : lynchStatus === 'failed' ? '分类数据加载失败' : '未覆盖'
  const earningsText = earningsLine.key === companyKey ? earningsLine.text : earningsNext ? `下次 ${earningsNext.date}（${confirmedText(earningsNext.confirmed)}）` : '事前预期、实际结果与预期差'
  const historyText = historyLine.key === companyKey ? historyLine.text : '逐年与近四季的营收、利润和现金流'
  const hasReport = (company.market === 'us' || company.market === 'cn' || company.market === 'hk' || company.market === 'adr') && (company.researchReport || company.metrics.some(([key]) => key === '圆桌复核日期'))
  const group = (id: CompanyTabId, title: string, children: React.ReactNode): JSX.Element => (
    <section id={id} role="tabpanel" className="cd-group" data-cd-group data-cd-title={title} aria-labelledby={tabButtonId(id)} hidden={tab !== id}>
      <h2 id={`${id}-title`} className="cd-group__title">{title}</h2>
      {children}
    </section>
  )
  const points = (title: string, items: string[], icon: JSX.Element): JSX.Element | null => items.length ? (
    <section className="rf-panel rf-panel--pad">
      <h3 className="rf-panel__head">{icon}{title}{oldTag && <span className="rf-sub">{oldTag}</span>}</h3>
      <ul className="cd-points">{items.map(t => <li key={t}>{displayMissing(t)}</li>)}</ul>
    </section>
  ) : null

  const outlook = (
    <>
      {company.certainty && <p className="rf-sub"><strong>有多大把握：</strong>{company.certainty}</p>}
      {company.duration && <p className="rf-sub"><strong>能管多久：</strong>{company.duration}</p>}
    </>
  )

  return scrubMissing(
    <Page className="rf rn-page cd-page">
      <div className="cd-body" key={companyKey} ref={mainRef} onClick={onAnchorClick}>
      <CompanyDetailHeader {...headerProps} />
      {cand.message && <p role="alert" className="rn-warn-text">{cand.message}</p>}

      <section id="cd-headline" className="rf-panel rf-panel--pad cd-headline" data-cd-title="一句话结论" data-cd-in="cd-group-conclusion" aria-labelledby="cd-headline-title">
        <div className="rf-panel__head">
          <BookOpen className="rf-icon" aria-hidden="true" /><h2 id="cd-headline-title">一句话结论</h2>
          {headlineTag && <span className="rf-sub"><span className="rf-dot rf-dot--warn" aria-hidden="true" />{headlineTag}</span>}
        </div>
        <p className="rf-lead">{displayMissing(company.plainLead ?? company.headline)}</p>
        {company.plainLead && (
          <Details foldId="more-a" className="cd-more">
            <summary className="summary-plain">原来的研究写法<ChevronRight className="rf-chevron" size={14} aria-hidden="true" /></summary>
            <p className="rf-sub">{displayMissing(company.headline)}</p>
            {rating.includes('（') && <p className="rf-sub">原来的评级：{displayMissing(rating)}</p>}
            {outlook}
          </Details>
        )}
        {!company.plainLead && outlook}
        <Details foldId="more-b" className="cd-more">
          <summary className="summary-plain">{company.ratioNote ? '空间怎么比、研究做全了没有' : '研究做全了没有'} {done}/{completeness.length}<ChevronRight className="rf-chevron" size={14} aria-hidden="true" /></summary>
          {company.ratioNote && <p className="rf-sub"><strong>盈亏比：</strong>{displayMissing(company.ratioNote)}</p>}
          <div className="rn-badges" aria-label={`最终返回标准完整度 ${done}/${completeness.length}`}>
            <span className="rn-inline-label">最终返回标准完整度 {done}/{completeness.length}</span>
            {completeness.map(([n, ok]) => (
              <span key={n} className={ok ? 'rn-pill is-done' : 'rn-pill'}>{ok ? '✓' : '○'} {n}</span>
            ))}
          </div>
        </Details>
      </section>

      <SignalStrip reviewedWait={reviewedWait} signals={signals.signals} dcf={dcfSummary} outdated={outdated} caution={caution} conflicts={conflictCount} />

      <CompanyTabs value={tab} onChange={selectTab} />
      <div className="cd-layout">
        <CompanyDetailToc items={tocItems} root={mainRef.current} currentGroup={tab} onJump={goTo} />
        <div className="cd-main">
          {group(COMPANY_TABS[0].id, '研究结论', <>
          {company.auto && (company.thesisSource && !company.reviewed ? (
            <Card id="cd-auto" className="cd-note" title="初筛研究">
              <p className="rn-text">下方的经营假设依据公司披露整理，仍需跟踪验证。行情由程序更新，尚未完成独立估值和买入条件核验。</p>
            </Card>
          ) : (
            <Card id="cd-auto" className="cd-note" title={company.reviewed ? '程序化研究页（已人工复核）' : '程序化研究页'}>
              <p className="rn-text">{company.metrics.some(([key]) => key === '圆桌复核日期') ? '本页源自程序化补全；本轮圆桌已另行核实公告并更正结论，旧模型已暂停认证。旧数值存档不等于逐项一手财务验证，分部占比、正常化估值与完整现金流仍需补齐。' : <>本页的财务数值、估值、三情景与买入区由脚本按统一规则计算（规则见「研究笔记 → 研究标准」），业务描述与行业判断为简述；{company.reviewed ? '已用最新半年报/指引人工复核评级与关键风险（见指标表「人工复核」行），但情景数值仍是脚本结果；' : ''}不含公司特有催化与风险，一手公告、分部占比、一致预期、自由现金流均未取到。结论用于筛选与排序，深度判断需回到公司公告。</>}</p>
            </Card>
          ))}
          {figures.length > 1 && (
            <section className="rf-panel rf-panel--pad" aria-labelledby="cd-figures-title">
              <h3 id="cd-figures-title" className="rf-panel__head"><BarChart3 className="rf-icon" aria-hidden="true" />{oldTag ? '关键数字' : heading.title}<span className="rf-sub">{[heading.period, oldTag].filter(Boolean).join(' · ')}</span></h3>
              <dl className="cd-figures">
                {figures.map((f, i) => {
                  const up = f.change && !/^[-−]/.test(f.change)
                  return (
                    <div key={i} className="rf-metric rf-metric--lg">
                      <dt className="rf-sub">{f.label}{f.from && !f.from.startsWith(f.label) && <small>{f.from}</small>}</dt>
                      <dd><b>{f.value}</b>{f.change && <span className={`rf-pill ${up ? 'rf-up' : 'rf-down'}`}>{f.change.replace('-', '−')}</span>}</dd>
                    </div>
                  )
                })}
              </dl>
              <a className="rf-link" href="#cd-metrics">全部指标与口径</a>
            </section>
          )}
          {(bulls.length > 0 || bears.length > 0) && (
            <div className="rf-grid2">
              {points('好的地方', bulls, <TrendingUp className="rf-icon" aria-hidden="true" />)}
              {points('要担心的', bears, <ShieldCheck className="rf-icon" aria-hidden="true" />)}
            </div>
          )}
          <CompanyFold foldId="compare" title="几种算法比一比" icon={Gauge} summary={conflictCount ? `有 ${conflictCount} 处说法不一样` : brief(signals.notes[0]) ?? '每种算法的结果和来历'}>
            <div id="cd-signals" data-cd-title="几种算法比一比">
              <SignalSummary summary={signals} sources={{ rating: `评级依据：${note?.rating ? noteSourceLabel(note) : researchLabel}${outdated.rating ? ` · ${STALE_LABEL}` : ''}`, scenario: `${pageScen.label}${outdated.scenario ? ` · ${STALE_LABEL}` : ''}` }} disclosures={signalDisclosures} extraConflicts={extraConflicts} stage={researchStage(company)} own={ownStage(!!lastDecision, !!(progress.dcf || progress.valuation))} />
            </div>
          </CompanyFold>
          {hasReport && (
            <CompanyFold foldId="checked" title={company.researchReport ? '这次查了什么' : '这次核对了哪些公告'} icon={FileSearch} summary={brief([company.evidenceReview?.question, company.evidenceReview?.finding].join('')) ?? '核对了哪些原件、还缺什么，附完整报告'}>
            <Card id="cd-research-report" title={company.researchReport ? '公司研究 · 本轮事实复核与估值初稿' : '腾讯自选股投研专家团 · 本轮公告复核'}>
              {company.evidenceReview ? <>
                <p className="rn-text"><strong>{company.evidenceReview.question}</strong></p>
                <p className="rn-text">{company.evidenceReview.finding}</p>
                <p className="rn-text"><strong>重新加一遍　</strong>{company.evidenceReview.reconciliation}</p>
                <p className="rn-text"><strong>往坏里想　</strong>{company.evidenceReview.stress}</p>
                <p className="rn-text"><strong>什么会让人改看好　</strong>{company.evidenceReview.up}</p>
                <p className="rn-text"><strong>什么说明看错了　</strong>{company.evidenceReview.down}</p>
              </> : <p className="rn-text">{firstCoverage
                ? '本次深度研究核对了公司披露、股本和现金流。报告列出每股测算、三种情景、主要反证和原件位置。预测与估值仍待后续财报验证。'
                : (company.market === 'hk' || company.market === 'adr') && company.researchReport ? '已逐家核读公司业绩原件并补充新行情，报告列明来源、旧结论修正及待补证据。部分公司有数值敏感性草案；两种独立估值、现金与股本桥接仍待补，旧评级和价位不作为当前结论。' : company.researchReport ? '已按公司核对财报与现金流，完整报告列明来源、旧结论调整及待补证据。估值假设尚未认证；林奇分类仍为此前的程序化筛选结果。' : '本轮已补充公司公告；证据分为公告原件、公告转载及待核实；旧情景价值的认证状态以本轮结论为准。“上轮”指标保留历史口径，林奇分类仍为此前的程序化筛选结果。'}</p>}
              <a href={`${import.meta.env.BASE_URL}${company.researchReport ?? (company.market === 'cn' ? CN_REPORT : SP500_REPORT)}`} target="_blank" rel="noreferrer" className="rn-link">查看本轮完整报告与一手来源</a>
              {company.previousReport && <> · <a href={`${import.meta.env.BASE_URL}${company.previousReport}`} target="_blank" rel="noreferrer" className="rn-link">上一轮复核报告（存档）</a></>}
            </Card>
            </CompanyFold>
          )}
          <nav className="rf-panel cd-next-links" aria-label="继续看">
            {([
              ['company-scenarios', LineChart, '估值与情景', scenarioLine],
              ['cd-earnings-track', CalendarClock, '财报和预期', earningsText],
              ['cd-discipline', ClipboardCheck, '多少钱才考虑、接下来看什么', (paused ? undefined : brief(company.next[0])) ?? (paused ? '价位待重估；含验证日历与口径说明' : '买入纪律、验证日历与口径说明')],
            ] as const).map(([id, Icon, title, text]) => (
              <a key={id} className="rf-row" href={`#${id}`}>
                <span className="rf-mono" aria-hidden="true"><Icon className="rf-icon" /></span>
                <span className="cd-fold__text"><b>{title}</b><span className="cd-fold__sum">{text}</span></span>
                <ChevronRight className="rf-chevron" size={16} aria-hidden="true" />
              </a>
            ))}
          </nav>
          <ResearchBrief market={company.market}
            researchDate={scenarioAsOf} oneSet={oneSet} priceDate={priceAge?.date}
            unverified={company.marketRefresh?.tradability === 'unverified'}
            valuation={company.valuation} decision={lastDecision} localError={!!cand.localError} today={today} onJump={goTo} />
          <ResearchNotice />
          </>)}

          {group(COMPANY_TABS[1].id, '业务与财务', <>
          <CompanyFold foldId="business" title="公司简介与业务分布" icon={Building2} defaultOpen summary={brief(company.segments?.slice(0, 2).filter(r => r.share && r.share !== '—').map(r => `${r.name} ${r.share}`).join('，')) ?? brief(company.profile) ?? '待补充'}>
          <Card id="cd-profile" title="公司简介与业务分布">
            {company.profile ? <p className="rn-text">{displayMissing(company.profile)}</p> : <p className="rn-text">{pending('公司简介')}</p>}
            {company.segments
              ? !company.segments.some(r => r.share && !/^(—|\[MISSING\])/.test(r.share)) && new Set(company.segments.map(r => r.note ?? '')).size === 1
                ? <p className="rn-text">主要业务：{company.segments.map(r => r.name).join('、')}。各占多少还没查到。</p>
                : <DataTable stack="seg" label="业务分布" heads={['业务 / 分部', '占比', '说明']} rows={company.segments.map(r => [r.name, <span className="rn-nowrap">{r.share || '—'}</span>, r.note || ''])} />
              : pending('业务分布')}
          </Card>
          </CompanyFold>

          <CompanyFold foldId="proscons" title="优势与缺点" icon={Scale} summary={brief(company.pros?.[0], company.cons?.[0]) ?? '待补充'}>
          <Card id="cd-proscons" title="优势与缺点">
            {company.pros || company.cons ? (
              <>
                <p className="rn-eyebrow">优势</p>
                {(company.pros || []).map((t, i) => row(t, i))}
                <p className="rn-eyebrow rn-gap">缺点</p>
                {(company.cons || []).map((t, i) => row(t, i, true))}
              </>
            ) : pending('优缺点')}
          </Card>
          </CompanyFold>

          <CompanyFold foldId="industry" title="行业趋势" icon={Sprout} summary={brief(company.industry?.[0]) ?? '待补充'}>
          <Card id="cd-industry" title="行业趋势">
            {company.industry ? company.industry.map((t, i) => row(t, i)) : pending('行业趋势')}
            {company.industry && <p className="rn-footnote">行业趋势含研究者判断，需随最新数据更新。</p>}
          </Card>
          </CompanyFold>
          {!lynchHidden && <CompanyFold foldId="type" title="公司类型" icon={Layers} summary={lynchLine}>{(() => {
            const ly = lynchInfo
            if (!ly) {
              const detail = lynchStatus === 'loading' ? '分类数据加载中…'
                : lynchStatus === 'failed' ? '分类数据加载失败，请稍后刷新重试。'
                : '这家还没有分类。'
              return <Card id="cd-lynch" title="公司类型"><p className="rn-text" role="status">{detail}</p></Card>
            }
            const peDay = lynchPeAsOfLabel(ly.peAsOf)
            return (
              <Card id="cd-lynch" title={<>公司类型：{ly.t}（同类里关注度 {ly.r}）{ly.m ? ` · ${ly.m.l}` : ''}</>}>
                <p className="rn-text">{displayMissing([...ly.w, ly.v].filter(Boolean).join('；'))}</p>
                <p className="rn-footnote rn-footnote--top">
                  {ly.pe ? `PE ${ly.pe}×` : 'PE 不适用'}{peDay ? `（${peDay}）` : ''}{ly.g !== null && ly.g !== undefined ? ` · 利润近一年 ${ly.g > 0 ? '+' : ''}${ly.g}%` : ''}{ly.c !== null && ly.c !== undefined ? `（两年年化 ${ly.c > 0 ? '+' : ''}${ly.c}%）` : ''}{ly.peg ? ` · PEG ${ly.peg}` : ''}{ly.ph ? ` · 周期位置：${ly.ph}` : ''}{ly.dy !== null && ly.dy !== undefined ? ` · 股息率 ${ly.dy}%` : ''}
                </p>
                {ly.f.map(x => <p key={x} className="rn-warn-text">⚠ {x}</p>)}
                {ly.m && (
                  <>
                    <TableWrap label="护城河财务证据" className="rn-gap">
                      <table className="ui-table rn-table rn-moat">
                        <tbody>
                          {ly.m.i.map(([name, ok, note]) => (
                            <tr key={name}>
                              <td>{name}</td>
                              <td>{ok === null ? '—' : ok ? '✓' : '✗'}</td>
                              <td>{note}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                    <p className="rn-footnote">护城河只看财务证据（{ly.m.s}/{ly.m.n} 项通过）：它检验品牌、网络效应、转换成本等通常留下的痕迹，不能证明护城河本身；无 FCF/股息（A 股、美股）。规则见「研究笔记 → 分类数据 → 林奇分组」。</p>
                  </>
                )}
              </Card>
            )
          })()}</CompanyFold>}
          <CompanyFold foldId="earnings" title="财报和预期" icon={CalendarClock} summary={earningsText}>
            <EarningsTrack market={company.market} code={company.code} onSummary={onEarningsSummary} />
          </CompanyFold>
          <CompanyFold foldId="history" title="财务历史" icon={History} defaultOpen summary={historyText}>
            <FinancialHistory market={company.market} code={company.code} onSummary={onHistorySummary} />
          </CompanyFold>
          <CompanySources market={company.market} code={company.code} valuation={company.valuation} />
          {company.metrics.length > 0 && (
            <CompanyFold foldId="metrics" title="关键指标" icon={Table2} summary={figures.length ? figures.slice(0, 2).map(f => `${f.label} ${f.value}${f.change ? `（${f.change}）` : ''}`).join('，') : `${company.metrics.length} 项指标、口径与旧研究存档`}>
            <section id="cd-metrics" className="rn-card" aria-label="关键指标" data-cd-title="关键指标">
              <SecurityUnit market={company.market} code={company.code} />
              <KeyMetricsTable metrics={company.metrics} market={company.market} />
            </section>
            </CompanyFold>
          )}

          <CompanyFold foldId="moat" title="靠什么赚钱，能不能守住" icon={BookOpenCheck} summary={brief(company.thesis[0]) ?? '待补充'}>
          <Card id="cd-thesis" title="靠什么赚钱，能不能守住">
            {company.thesis.length > 0 ? company.thesis.map((t, i) => row(t, i)) : pending('')}
            {company.thesisSource && (
              <p className="rn-footnote">
                经营假设依据 <a href={company.thesisSource.url} target="_blank" rel="noopener noreferrer" className="rn-link">
                  {company.thesisSource.title} <ExternalLink size={14} aria-hidden="true" />
                </a>
              </p>
            )}
            {company.growth && (
              <>
                <p className="rn-eyebrow rn-gap">增长来源与持续性</p>
                {company.growth.map((t, i) => row(t, i))}
              </>
            )}
            {company.moat && (
              <>
                <p className="rn-eyebrow rn-gap">护城河</p>
                {company.moat.map((t, i) => row(t, i))}
              </>
            )}
          </Card>
          </CompanyFold>
          </>)}

          {group(COMPANY_TABS[2].id, '估值与情景', <>
          <CompanyFold foldId="models" title="几套估值怎么看" icon={Scale} defaultOpen summary={rolesLine}>
            <CompanyValuationBasis {...headerProps} />
          </CompanyFold>
          <CompanyFold foldId="scenarios" title="好、中、坏三种情况值多少" icon={LineChart} defaultOpen summary={scenarioLine}>
          <Card title="好、中、坏三种情况值多少" id="company-scenarios">
            {pageScen.source === 'research' && company.scenarios?.some(s => isPausedScenarioChange(s.change)) && (
              <p className="rn-footnote">这是以前算的旧价，已经停用，只留着给你查，页面别处都没有用它。</p>
            )}
            {pageScen.source === 'note' && !pageScen.researchMatches ? (
              <>
                <DataTable label="三种情况值多少" stack="scen4" heads={['情况', '值多少', '和现价比', '来源']}
                  rows={(pageScen.scenarios ?? []).map(r => [
                    <span className="rn-nowrap">{r.name}</span>,
                    <strong className="rn-strong rn-nowrap">{noDraft(scenarioPriceText(r.price))}</strong>,
                    <span className="rn-nowrap">{price && r.price.value ? `${r.price.value >= price ? '+' : ''}${((r.price.value / price - 1) * 100).toFixed(1)}%` : '—'}</span>,
                    <span className="rn-small-metrics">{pageScen.label}</span>,
                  ])} />
                {pageScen.originalLine && <p className="rn-footnote cd-scenarios-original">{pageScen.originalLine}。</p>}
              </>
            ) : company.scenarios ? (
              <DataTable label="三种情况值多少" stack="scen5" heads={['情况', '假设', '值多少', '和现价比', '看到什么算数']}
                rows={company.scenarios.map(r => [
                  <span className="rn-nowrap">{r.name}{r.prob && r.prob !== '—' ? `（${r.prob}）` : ''}</span>,
                  <span className="rn-cell-wide">{r.assumption}{r.multiple && <><br /><strong>{r.multiple}</strong></>}</span>,
                  <strong className="rn-strong rn-nowrap">{noDraft(scenarioPriceText(r.price))}</strong>,
                  <span className="rn-nowrap">{isPausedScenarioChange(r.change) ? '停用了' : noDraft(r.change)}</span>,
                  <span className="rn-small-metrics">{r.trigger}</span>,
                ])} />
            ) : scenRows ? (
              <DataTable label="三种情况值多少" stack="scen4" heads={['情况', '值多少', '和现价比', '看到什么算数']} rows={scenRows} />
            ) : (
              scenText ? <p className="rn-text">{displayMissing(scenText)}</p> : pending('三情景估值表')
            )}
            {pageScen.source === 'note' && pageScen.researchMatches && <p className="rn-footnote cd-scenarios-source">三档情景价即{pageScen.label}，与页首情景卡、信号表、K 线价位和估值对账同一套。</p>}
            <p className="rn-footnote">{cnRevalued
              ? '按 2027 年底的盈利、普通股权益或收入假设除以估值股本，再乘对应倍数。情景价未折现，不含股息和交易成本。'
              : firstCoverage
              ? '情景价对应 2027 年底，按每股盈利乘市盈率或每股收入乘市销率估算，并按股价币种列示。未计股息和交易费用，未折现至今日。'
              : `算法：${/净资产/.test(company.scenarios?.[0]?.multiple ?? '') ? '每股净资产' : /收入/.test(company.scenarios?.[0]?.multiple ?? '') ? '每股收入' : '每股能赚多少'} × 给多少倍。这两个数都是研究假设，价格是估算的初稿，不是目标价，也不保证能到。`}</p>
          </Card>
          </CompanyFold>
          {valuationReconcile.sources.length > 0 && (
            <CompanyFold foldId="reconcile" title="几种算法对不对得上" icon={ListChecks} defaultOpen={!!reconcileConflict} summary={brief(GRADE_LABEL[valuationReconcile.grade], valuationReconcile.sources.length > 1 ? `一共 ${valuationReconcile.sources.length} 种，${valuationReconcile.sources.filter(x => x.weight > 0).length} 种能用` : undefined)}>
              <ReconcileCard rec={valuationReconcile} />
            </CompanyFold>
          )}

          <CompanyFold foldId="formula" title={sameSet ? '这套估价怎么算的' : `综合估值 · ${v ? STATUS_LABEL[v.status] : '等待数据'}`} icon={Landmark} summary={valuationLine}>
            <CompanyValuationDetail company={company} note={note} oneSet={sameSet} />
          </CompanyFold>
          <CompanyFold foldId="dcf" title="自己按现金流算一算" icon={Calculator} summary={dcfLine}>
          <div id="cd-quick-dcf" data-cd-title="快速 DCF（简版）">
            <QuickDcf market={company.market} code={company.code} name={company.name} price={dcfPrice} priceDate={priceAge?.date} />
          </div>
          </CompanyFold>
          <CompanyFold foldId="price" title="股价走势" icon={CandlestickChart} summary={price ? `现价 ${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}（${priceAge?.date ?? '日期待核'}），日线、周线与研究价位` : '日线、周线与研究价位'}>
          <CompanyChartSection
            market={company.market}
            code={company.code}
            name={company.name}
            priceDate={company.marketRefresh?.priceDate}
            scenariosHref="#company-scenarios"
            levels={{
              market: company.market,
              anchor: { price, date: priceAge?.date, days: priceAge?.days, stale: priceAge?.stale, currency: company.marketRefresh?.currency },
              scenarios: pageScen.scenarios,
              scenarioSource: `${pageScen.label}${outdated.scenario ? ' · 财报前' : ''}`,
              dcf: dcfSummary,
            }}
          />
          </CompanyFold>
          {hasCompanyRatings(company.market) && (
            <CompanyFold foldId="ratings" title="近期机构评级" icon={Users} summary="外部券商的评级和目标价变动，不参与本站计算" onOpen={open => { if (open) setRatingsOpen(companyKey) }}>
              <CompanyRatings market={company.market} code={company.code} expanded={ratingsOpen === companyKey} />
            </CompanyFold>
          )}
          </>)}

          {group(COMPANY_TABS[3].id, '风险与反证', <>
          <CompanyFold foldId="risk" title="最可能看错在哪" icon={ShieldAlert} defaultOpen summary={company.risk.length ? `${company.risk.length} 条，先看第一条` : '待补充'}>
          <Card id="cd-risk" title="最可能看错在哪">
            {company.risk.length > 0 ? company.risk.map((t, i) => row(t, i, true)) : pending('')}
          </Card>
          </CompanyFold>

          <CompanyFold foldId="bullbear" title="正反两面" icon={MessagesSquare} defaultOpen summary={brief(company.bullBear?.verdict) ?? '本页未做多空对抗检验'}>
          <Card id="cd-bullbear" title="正反两面">
            {company.bullBear ? (
              <>
                {([['看好的理由', company.bullBear.bull], ['担心的理由', company.bullBear.bear], ['结论', company.bullBear.verdict]] as const).map(([name, text]) => (
                  <div key={name} className="rn-bullbear">
                    <span className="rf-tag">{name}</span>
                    <p>{displayMissing(text)}</p>
                  </div>
                ))}
                <p className="rn-footnote">整理自研究页内容，不是独立的多空对抗检验。</p>
              </>
            ) : pending('（本页未做多空对抗检验）')}
          </Card>
          </CompanyFold>
          </>)}

          {group(COMPANY_TABS[4].id, '决策与跟踪', <>
          <CompanyFold foldId="buy" title="多少钱才考虑" icon={Target} defaultOpen summary={(discipline[0][1]?.startsWith('约 ') ? discipline[0][1].split('：')[0] : brief(discipline[0][1])) ?? '还没有算出来'}>
          <Card id="cd-discipline" title="多少钱才考虑">
            <DataTable stack="pair" label="多少钱才考虑" rows={discipline.filter(d => d[1] || !paused).map(([label, text]) => [<span className="rn-nowrap">{label}</span>, text || pending('')])} />
            <p className="rn-footnote">这些价位是研究用的假设，不是叫你买卖。</p>
          </Card>
          </CompanyFold>

          <CompanyFold foldId="next" title="接下来看什么" icon={ClipboardCheck} defaultOpen summary={brief(company.calendar?.[0]) ?? brief(company.next[0]) ?? '待补充'}>
          <Card id="cd-next" title="接下来看什么">
            {(company.next.length > 0 || company.calendar) ? [...company.next, ...(company.calendar || [])].filter(t => !paused || !/买入区|买入观察|(加仓|减仓).*[$¥]/.test(t)).map((t, i) => (
              <div key={i} className="rn-check">
                <ArrowRight size={16} aria-hidden="true" />
                <span>{displayMissing(t)}</span>
              </div>
            )) : pending('')}
          </Card>
          </CompanyFold>

          {(company.pitfalls || company.aiNote) && (
            <CompanyFold foldId="pitfalls" title="容易看错的地方" icon={AlertTriangle} summary={brief(company.pitfalls?.[0]) ?? brief(company.aiNote)}>
            <Card id="cd-pitfalls" title="容易看错的地方">
              {(company.pitfalls || []).map((t, i) => row(t, i, true))}
              {company.aiNote && row(`AI 的位置：${company.aiNote}`, 99)}
            </Card>
            </CompanyFold>
          )}

          <CompanyFold foldId="dates" title="数据是哪天的" icon={Info} summary={`行情 ${priceAge?.date ?? '日期待核'}，研究 ${researchDate?.date ?? '日期未知'}`}>
          <Card id="cd-asof" title="数据是哪天的">
            <p className="rn-text">{displayMissing(oneSet ? company.asOf.replace('。原研究：', '。研究：') : company.asOf)}</p>
            <p className="rn-text">收录批次：{company.batch}</p>
            {company.url && (
              <a href={company.url} target="_blank" rel="noreferrer" className="rn-back">
                <ExternalLink size={14} aria-hidden="true" /> 在 Notion 查看完整研究页
              </a>
            )}
          </Card>
          </CompanyFold>
          </>)}

          <p className="rn-disclaimer">
            内容整理自 Notion 个人研究笔记，仅为研究记录，不构成投资建议。情景价值与价位为研究假设，非目标价。
          </p>
        </div>
      </div>
      </div>
    </Page>
  ) as JSX.Element
}
