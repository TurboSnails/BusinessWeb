import { COMPANY_VIEWS, MARKETS, NOTE_VIEWS, TABS as TAB_DATA, type TabId } from './ResearchNotes.data'
import React, { lazy, Suspense, useState, useEffect, useRef } from 'react'
import { Link, Navigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { PageTabs, PageTitle, Segmented } from '../components/ui/PageTabs'
import {
  Compass,
  ListChecks,
  ChartNoAxesColumn,
  Layers,
  Grid3x3,
  Search,
  Star,
  Crosshair,
  CheckCircle2,
  AlertTriangle,
  CalendarClock,
  SlidersHorizontal,
  Info,
  ChevronDown,
} from 'lucide-react'
import {
  NOTION_SYNC_DATE,
  portfolioV6,
  philosophy,
  sp500Sectors,
  sp500Note,
  cnChains,
  chemRanking,
  newMaterialRanking,
  healthProgress,
  compositeRank,
  tradeWatch,
  tradeEvents,
  hkWatchTargets,
  toneOf,
  Tone
} from '../data/notionNotes'
import { useCompanyList, useLynch, lynchFor, sectorsOf, loadMarketValuations, Market, ListCompany, LynchInfo } from '../data/companies'
import { ratingBucket } from '../features/signals/companySignals'
import { RESEARCH_STAGE, researchStage, type ResearchStage } from '../features/signals/maturity'
import { researchDateText, STALE_LABEL } from '../features/signals/reportFreshness'
import { useReportDates } from '../features/signals/useReportDates'
import { cheapOnes, isCheap, libraryPlain } from '../features/signals/libraryPlain'
import { NearCheapCard } from '../features/research/ReviewNotes'
import { byGap, useReviewedGates, type ReviewedGate } from '../features/research/reviewedGates'
import PlainCard from '../components/PlainCard'
import { hold } from '../utils/hold'
import { localDay } from '../components/DecisionDialog'
import CompanyCombined from '../components/CompanyCombined'
import CandidateButton from '../components/CandidateButton'
import { DcfCell, DcfFilterChips } from '../components/DcfCell'
import { useToolSources } from '../features/candidates/useToolSources'
import { dcfOf } from '../features/candidates/links'
import { DCF_FILTERS, matchDcfFilter, type DcfFilterId } from '../features/dcf/filter'
import { CompanyValuationCell, CompanyValuationFilterChips } from '../features/company-valuation/CompanyValuation'
import { hasPresentValuation, matchValuationFilter, VALUATION_FILTERS, type ValuationFilter } from '../features/company-valuation/model'
import { useCandidates } from '../features/candidates/useCandidates'
import { hasCandidate } from '../features/candidates/store'
import ResearchNotice from '../components/research/ResearchNotice'
import LynchMetrics from '../components/research/LynchMetrics'
import InvestmentPageToc from '../components/InvestmentPageToc'
import ResearchMethod from '../features/research-method/ResearchMethod'
import { NDX_CODES, NDX_ASOF } from '../data/ndx100'
import { Callout, Page, PageDataFreshness, Stat, TableWrap } from '../components/ui'
import '../styles/research.css'


const StockLookup = lazy(() => import('../features/stock-lookup/StockLookup'))

// 顺序按使用频率：先查公司，个股查询次之；方法和配套笔记放后面，存档垫底。候选池已独立成 /candidates 页
const tabIcons = {
  'companies': Grid3x3,
  'lookup': Search,
  'method': Compass,
  'notes': Layers,
  'watch': Crosshair,
}
// 手机上每家公司占一整张卡片，评级列表先露 5 家、搜索时露 20 家，免得一页太长
const isPhone = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 640px)')?.matches
const firstRows = (short: boolean): number => (isPhone() ? (short ? 5 : 20) : 60)
const tabs = TAB_DATA.map(tab => ({ ...tab, icon: tabIcons[tab.id] }))

const marketLabel = (m: Market): string => (m === 'us' ? '标普500' : m === 'hk' ? '港股' : m === 'adr' ? '美股非标普' : m === 'ndx' ? '纳指100' : '沪深')

// 旧链接（?tab=category&m=watch 等）映射到新页签，收藏和公司页的返回链接继续可用
function resolveTab(tab: string | null, m: string | null): TabId {
  if (tab === 'category') return m === 'watch' ? 'watch' : m === 'pool' ? 'pool' : 'companies'
  if (tab === 'pool') return 'pool'
  if (tab === 'standard') return 'method'
  if (tab === 'philosophy' || tab === 'strategy') return 'notes'
  return tabs.some(t => t.id === tab) ? (tab as TabId) : 'companies'
}

// 研究评级的语气 → 共享标签色：好=绿、条件=中性、注意=暖橙、回避=红
const BADGE_TONE: Record<Tone, string> = { green: 'accent', blue: 'neutral', orange: 'warm', red: 'up', gray: 'muted' }
const badge = (tone: Tone, extra = ''): string => `ui-badge ui-badge--${BADGE_TONE[tone]}${extra ? ` ${extra}` : ''}`

const RATING_FILTERS = ['全部', '优先关注', '条件关注', '观察', '回避', '未估值'] as const
const VIEW_ICONS = { list: ListChecks, lynch: Layers, combined: SlidersHorizontal, overview: ChartNoAxesColumn }
const LYNCH_TYPES = ['快速增长型', '稳健型', '缓慢增长型', '周期型', '困境反转型', '资产型', '数据不足'] as const
const LYNCH_TIERS = ['高', '中', '低', '待定'] as const
const LYNCH_MOATS = ['全部', '宽', '窄'] as const
const STAGE_FILTERS = ['全部', 'verified', 'draft', 'screen'] as const
const REPORT_FILTERS = ['all', 'stale', 'unknown'] as const
const REPORT_FILTER_LABEL: Record<typeof REPORT_FILTERS[number], string> = { all: '全部', stale: STALE_LABEL, unknown: '日期未知' }
const FILTER_KEYS = ['so', 'q', 'rating', 'stage', 'er', 'lt', 'lm', 'ly', 'vf', 'dcf', 'sec', 'grp'] as const

/** 列表里只写评级本身，括号里的说明放到悬停提示 */
const shortRating = (rating: string): string => {
  const base = rating.split(/[（(]/)[0].trim() || rating
  return base.length > 12 ? `${base.slice(0, 12)}…` : base
}

const pickOne = <T extends string>(raw: string | null, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(raw ?? '') ? (raw as T) : fallback

/** 列表条件指纹：滚动恢复只在条件相同时生效 */
const listKeyOf = (sp: URLSearchParams): string =>
  FILTER_KEYS.map(k => `${k}=${sp.get(k) ?? ''}`).concat(`m=${sp.get('m') ?? ''}`, `v=${sp.get('v') ?? ''}`).join('&')

export default function ResearchNotes(): JSX.Element {
  const methodRef = useRef<HTMLDivElement | null>(null)
  // 页签/市场/板块/筛选都在 URL：从公司二级页返回时能回到同一份列表
  const navType = useNavigationType()
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const mParam = params.get('m')
  const activeTab = resolveTab(tabParam, mParam)
  const catMarket: Market = mParam === 'cn' || mParam === 'hk' || mParam === 'adr' || mParam === 'ndx' ? mParam : 'us'
  const notesView = params.get('n') === 'v6' || tabParam === 'strategy' ? 'v6' : 'framework'
  const vParam = params.get('v')
  const view = vParam === 'combined' ? 'combined' : vParam === 'overview' ? 'overview' : vParam === 'lynch' ? 'lynch' : 'list'
  const progSector = params.get('sec') || '全部'
  const progGroup = params.get('grp') || '全部' // adr/ndx 地域分组（region）或 cn 主题（theme）
  const q = params.get('q') ?? ''
  const ratingF = pickOne(params.get('rating'), RATING_FILTERS, '全部')
  const stageF = pickOne(params.get('stage'), STAGE_FILTERS, '全部') as ResearchStage | '全部'
  const reportF = pickOne(params.get('er'), REPORT_FILTERS, 'all')
  const lTier = pickOne(params.get('lt'), ['全部', ...LYNCH_TIERS] as const, '全部')
  const lMoat = pickOne(params.get('lm'), LYNCH_MOATS, '全部')
  const lType = pickOne(params.get('ly'), ['全部', ...LYNCH_TYPES] as const, '全部')
  const dcfF = pickOne(params.get('dcf'), DCF_FILTERS.map(f => f.id), 'all')
  const valuationRaw = params.get('vf')
  const valuationF: ValuationFilter = VALUATION_FILTERS.some(f => f.id === valuationRaw) || valuationRaw === 'numeric'
    ? (valuationRaw as ValuationFilter) : 'all'
  const inCategory = activeTab === 'companies'
  // 只加载当前市场需要的数据：纳指页签由美股 + ADR + 纳指新增三部分拼成
  const needs = (m: Market): boolean => inCategory && (catMarket === m || (catMarket === 'ndx' && (m === 'us' || m === 'adr')))
  const { list: usList, loading: usLoading, partial: usPartial, retry: usRetry } = useCompanyList('us', needs('us'))
  const { list: cnList, loading: cnLoading, partial: cnPartial, retry: cnRetry } = useCompanyList('cn', needs('cn'))
  const { list: hkList, loading: hkLoading, partial: hkPartial, retry: hkRetry } = useCompanyList('hk', needs('hk'))
  const { list: adrList, loading: adrLoading, partial: adrPartial, retry: adrRetry } = useCompanyList('adr', needs('adr'))
  const { list: ndxNewList, loading: ndxNewLoading, partial: ndxPartial, retry: ndxRetry } = useCompanyList('ndx', needs('ndx'))
  // 公司库只读精简列表（data/list/{market}.json），不含林奇字段；林奇数据只在「林奇分类」「综合筛选」视图按需加载
  const needLynch = inCategory && (view === 'lynch' || view === 'combined')
  const lynchState = useLynch(needLynch)
  const lynch = lynchState.data
  // 刚切到林奇视图、数据还没到（含首个渲染帧）时显示加载骨架，不冒充「没有符合条件」
  const lynchPending = needLynch && (lynchState.loading || (!lynchState.failed && Object.keys(lynch).length === 0))
  const cand = useCandidates(inCategory)
  // 财报新旧：研究日期与最近一次已披露财报比较（features/signals/reportFreshness）
  const reportDates = useReportDates(localDay(), inCategory && view !== 'overview')
  const reportKindOf = (c: ListCompany): 'stale' | 'unknown' | 'ok' => {
    const kind = reportDates.of(c).kind
    return kind === 'stale' || kind === 'unknown' ? kind : 'ok'
  }
  // 重看过的公司的便宜价：列表直接写还要再跌多少，并按远近排
  const gates = useReviewedGates(inCategory && view === 'list')
  const gateByKey = new Map((gates ?? []).map(g => [g.key, g]))
  /** 研究早于最近财报的、结论是先不碰的，不给便宜价 */
  const gateOf = (c: ListCompany): ReviewedGate | undefined => {
    const g = gateByKey.get(`${c.market}:${c.code}`)
    return g && !/^(回避|等待证据)/.test(c.rating) && reportKindOf(c) !== 'stale' ? g : undefined
  }
  const oldOrder = params.get('so') === 'old'
  const tools = useToolSources()
  const dcfOk = (c: ListCompany): boolean => dcfF === 'all' || matchDcfFilter(dcfF, dcfOf(c.market, c.code, tools))
  const isCand = (c: ListCompany): boolean => hasCandidate(cand.items, c.market, c.code)
  const toggleCand = (c: ListCompany): void => cand.toggle(c.market, c.code)
  const shortList = view === 'list' && !q.trim()
  const [limit, setLimit] = useState(() => firstRows(shortList))
  const updateParams = (patch: Record<string, string | null>, replace = true): void =>
    setParams(prev => {
      const next = new URLSearchParams(prev)
      Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)))
      return next
    }, { replace })
  // 筛选一律 replace；一级页签用 push，返回键能回到上一个页签（L8）
  const setFilter = (patch: Record<string, string | null>): void => updateParams(patch, true)
  const setQ = (value: string): void => setFilter({ q: value.trim() ? value : null })
  const setRatingF = (value: string): void => setFilter({ rating: value === '全部' ? null : value })
  const setStageF = (value: ResearchStage | '全部'): void => setFilter({ stage: value === '全部' ? null : value })
  const setReportF = (value: typeof REPORT_FILTERS[number]): void => setFilter({ er: value === 'all' ? null : value })
  const setLTier = (value: string): void => setFilter({ lt: value === '全部' ? null : value })
  const setLMoat = (value: string): void => setFilter({ lm: value === '全部' ? null : value })
  const setLType = (value: string): void => setFilter({ ly: value === '全部' ? null : value })
  const setDcfF = (value: DcfFilterId): void => setFilter({ dcf: value === 'all' ? null : value })
  const setValuationF = (value: ValuationFilter): void => setFilter({ vf: value === 'all' ? null : value })
  const clearListFilters = (): Record<string, string | null> => ({
    q: null, rating: null, stage: null, er: null, lt: null, lm: null, ly: null, vf: null, dcf: null, sec: null, grp: null,
  })
  const resetFilters = (): void => setFilter(clearListFilters())
  useEffect(() => { setLimit(firstRows(shortList)) }, [catMarket, progSector, progGroup, q, ratingF, lTier, lMoat, lType, view, dcfF, valuationF, stageF, reportF, shortList])
  const setActiveTab = (t: TabId): void => updateParams({ tab: t, n: null }, false)
  // 切换市场时顺带清空筛选，避免上一个市场的评级/类型让新市场列表为空
  const setCatMarket = (m: Market): void => updateParams({ tab: 'companies', m, ...clearListFilters() }, true)
  const [zoomImg, setZoomImg] = useState<{ src: string; title: string } | null>(null)

  // 从公司二级页返回时，仅在列表条件相同时恢复滚动；否则回到顶部。只看进入本页那一刻的导航方式与列表条件
  const [arrival] = useState(() => ({ pop: navType === 'POP', listKey: listKeyOf(params) }))
  useEffect(() => {
    let y = 0
    try {
      const raw = sessionStorage.getItem('rn-scroll')
      sessionStorage.removeItem('rn-scroll')
      if (arrival.pop && raw) {
        const parsed = JSON.parse(raw) as { y?: number; key?: string; limit?: number } | number
        if (typeof parsed === 'object' && parsed && parsed.key === arrival.listKey) {
          y = Number(parsed.y) || 0
          // 之前点过「显示更多」的，回来时也要列出同样多，才滚得到原位
          if (Number(parsed.limit) > 0) setLimit(Number(parsed.limit))
        }
      }
    } catch { /* 隐私模式或旧格式忽略 */ }
    window.scrollTo(0, y)
  }, [arrival])

  const hint = (children: React.ReactNode): JSX.Element => <p className="rn-hint">{children}</p>

  const Table = ({ heads, rows, label, className }: { heads: string[]; rows: React.ReactNode[][]; label?: string; className?: string }): JSX.Element => (
    <TableWrap label={label ?? heads.join(' / ')} stickyHeader className={className}>
      <table className="ui-table rn-table">
        <thead>
          <tr>{heads.map(h => <th key={h} scope="col">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )

  const checkRow = (text: React.ReactNode, accent: string, key?: React.Key, icon: 'check' | 'warn' = 'check'): JSX.Element => (
    <div key={key} className="rn-check">
      {icon === 'check' ? <CheckCircle2 size={16} color={accent} aria-hidden="true" /> : <AlertTriangle size={16} color={accent} aria-hidden="true" />}
      <span>{text}</span>
    </div>
  )

  const flowStep = (num: number, children: React.ReactNode): JSX.Element => (
    <div key={num} className="rn-step">
      <span className="rn-step__num" aria-hidden="true">{num}</span>
      <div className="rn-step__body">{children}</div>
    </div>
  )

  const metricCard = (label: string, value: string): JSX.Element => <Stat key={label} label={label} value={value} />

  const quote = (children: React.ReactNode): JSX.Element => <blockquote className="rn-quote">{children}</blockquote>

  const disclaimer = (
    <p className="rn-disclaimer">
      内容整理自 Notion 个人笔记（{NOTION_SYNC_DATE}），仅为研究记录，不构成投资建议。
    </p>
  )

  const usSectors = sectorsOf(usList)
  // 纳指页签：101只权益证券（100家公司）=引用已有研究页+9家手工研究（market为ndx）。
  // HONA 已进标普500：手工研究页归 us 分组（details/ndxToSp500.ts），纳指页签按代码引用标普页，不再另存 ndx:HONA。
  const ndxByCode = new Map<string, ListCompany>()
  for (const c of [...ndxNewList, ...usList, ...adrList]) if (!ndxByCode.has(c.code)) ndxByCode.set(c.code, c)
  // 纳指新增的 9 家排在最前（便于复核），其余按成分名单顺序
  const ndxAll = NDX_CODES.map(code => ndxByCode.get(code)).filter((c): c is ListCompany => !!c)
  const ndxList = [...ndxAll.filter(c => c.market === 'ndx'), ...ndxAll.filter(c => c.market !== 'ndx')]
  const ndxLoading = usLoading || adrLoading || ndxNewLoading
  const progList = catMarket === 'cn' ? cnList : catMarket === 'hk' ? hkList : catMarket === 'adr' ? adrList : catMarket === 'ndx' ? ndxList : usList
  const combinedLoading = catMarket === 'cn' ? cnLoading : catMarket === 'hk' ? hkLoading : catMarket === 'adr' ? adrLoading : catMarket === 'ndx' ? ndxLoading : usLoading
  // 程序化补全 JSON 失败时只剩手工研究页：提示名单不完整，计数不能称完整
  const progPartial = catMarket === 'cn' ? cnPartial : catMarket === 'hk' ? hkPartial : catMarket === 'adr' ? adrPartial : catMarket === 'ndx' ? (usPartial || adrPartial || ndxPartial) : usPartial
  const retryProg = (): void => {
    if (catMarket === 'cn') cnRetry()
    else if (catMarket === 'hk') hkRetry()
    else if (catMarket === 'adr') adrRetry()
    else if (catMarket === 'ndx') { if (usPartial) usRetry(); if (adrPartial) adrRetry(); if (ndxPartial) ndxRetry() }
    else usRetry()
  }
  const progSectors = sectorsOf(progList)
  // 板块统一为 GICS / 中证一级后，ADR 地域分组与 A 股主题单列一排筛选，不再混在板块里
  const groupOf = (c: ListCompany): string | undefined => c.region ?? c.theme
  const groupLabel = catMarket === 'cn' ? '主题' : '地区'
  const progGroups = Array.from(new Set(progList.map(groupOf).filter((g): g is string => !!g)))
  const secList = progList.filter(c => (progSector === '全部' || c.sector === progSector) && (progGroup === '全部' || groupOf(c) === progGroup))
  // 评级归档规则见 features/signals/companySignals 的 ratingBucket（公司页信号汇总共用）
  const ratingOf = (c: { rating: string }): string => ratingBucket(c.rating)
  const plainItems = progList.map(c => ({ c, rating: ratingOf(c), kind: reportKindOf(c), cheap: isCheap(c) }))
  const cheapNow = cheapOnes(plainItems)
  const hkScreenCount = hkList.filter(c => researchStage(c) === 'screen').length
  // 覆盖说明里的家数从列表现算；「初筛」与列表成熟度徽标同口径（features/signals/maturity）
  const usScreenCount = usList.filter(c => researchStage(c) === 'screen').length
  const usConstituentAdds = usList.filter(c => c.batch.startsWith('补全·标普500成分')).map(c => c.code)
  const cnScreenCount = cnList.filter(c => researchStage(c) === 'screen').length
  const cnConstituentAdds = cnList.filter(c => c.batch.startsWith('补全·沪深300成分')).map(c => `${c.name} ${c.code}`)
  const hkOfficialAsOf = '2026-11-27' // 与 public/data/market-cycle-universes.json 恒指/恒科官方快照日一致
  const hkNote = `港股范围 = 恒指 + 恒科当期成分（恒生官方名单 ${hkOfficialAsOf}）∪ 主要 H 股龙头补充，共 ${hkList.length} 家；其中 ${hkScreenCount} 家为程序化初筛，尚无手工研究页。研究池不是纯官方指数口径，保留已调出成分与 H 股龙头补充。既有手工研究页数据来自东方财富：PE/PB/股息率直接取其已换算值（港股报告币种常与交易币种不同，不能自行用 EPS 除股价）；增速按财年窗口计算，并附最新中期利润同比。手工页曾按股票分析专家标准核读（aktools + 2026 中期业绩）；赣锋锂业、中国铝业、中国铁建、中国交建、中国建材、信义玻璃、信义光能等部分公司证据不全处标 [MISSING]。2026 年 12 月新增深度研究的公司按披露币种测算每股盈利或收入，人民币报表按列明的汇率假设折算为港元。多数已研究公司盈亏比低于 1:1，评级以观察为主，反映价格已含较高预期而非数据缺失。`
  const usCoverageNote = `本地共 ${usList.length} 条研究记录，其中 ${usScreenCount} 条成熟度为「初筛」（程序化补全或没有可用情景价）${usConstituentAdds.length ? `；按当期成分补入 ${usConstituentAdds.length} 家：${usConstituentAdds.join('、')}` : ''}。研究池每周与公开成分名单比对（datasets/s-and-p-500-companies，维基同步，非标普官方权重），缺少成分只告警；名单内保留已调出的历史对照，所以记录数不等于今日成分公司数，也不等于深研完成数。标普500官方口径为500家公司，股份类别条数另计。补入成分的研究进度按公司标注，行情更新不会重新核准经营假设。2026-10 审计时原 294 条补全记录中 238 条明确缺少 FCF、2 条带财报滞后提示。全池完成旧模型审计，不等同于逐家一手公告深研；未经本轮公告复核的记录保留上轮结论用于检索。`
  const cnCoverageNote = `沪深市场没有名为「沪深500」的官方指数。本页的范围 = 沪深300（300 家大盘股）∪ 中证500（500 家中盘股）∪ 此前整理的产业链龙头中不在这两个指数内的补充公司，当前共 ${cnList.length} 家，其中 ${cnScreenCount} 家成熟度为「初筛」${cnConstituentAdds.length ? `（按中证官方成分补入的沪深300 成分：${cnConstituentAdds.join('、')}，研究进度见各公司页面）` : ''}。2026-10 整理时范围共 837 家、已覆盖 832 家（手工研究页 26 家 + 程序化页 806 家）；未覆盖 5 家：越秀资本（000987）、国盛证券（002670）、电投水电（600292）、永安期货（600927）——财务数据口径不适用本规则；九号公司（689009）——数据接口失败。A 股页面的业务描述取自同花顺主营介绍；沪深300 成分股补写了护城河、行业判断与公司特有风险的简述（初筛占位除外），中证500 成分股只有按中证行业分类的行业简述；评级用于筛选与排序。`
  const adrNote = '美股非标普研究池（2026-10-07 复核时66家）按地区分组覆盖：海外龙头30家、中概21家、新兴市场平台13家、新上市/热门2家；板块按 GICS 一级，地区分组见「地区」筛选；名单是研究池，不是官方指数。2026-10-07已逐家核读公司或监管财务原件，更新常规交易价快照、证券单位、财报期、一次性损益、旧结论修正与风险证伪。采用单模型多视角复核，15个批次每批3–5家。汇丰与道明银行有静态BV/ROE敏感性草案，全部66家均未完成两种独立估值认证；旧买入区、赔率及未经核实的美元EPS折算不作为当前结论。每家公司可打开本轮完整报告；缺证据标[MISSING]，不把缺证直接解释成经营恶化。'
  const ndxNote = (): string => {
    const sp = ndxList.filter(c => c.market === 'us').length
    const ad = ndxList.filter(c => c.market === 'adr').length
    const nw = ndxList.filter(c => c.market === 'ndx').length
    const alsoSp = ndxList.filter(c => c.market === 'ndx' && usList.some(u => u.code === c.code)).map(c => c.code)
    return `纳指100 页签列出 ${ndxList.length} 只权益证券（GOOGL 与 GOOG 为同一公司两类股）：其中 ${sp} 只与标普500 重合、${ad} 只属于「美股非标普」，直接引用已有研究页；另有 ${nw} 家手工研究，市场标记为 ndx${alsoSp.length ? `（其中 ${alsoSp.join('、')} 已进标普500，标普500 页签另列程序化初筛条目，这里引用手工研究页）` : '，不计入标普500'}。${NDX_ASOF} 当前价格与采集时间逐家公司单列；原财务与模型不是本轮重新认证，估值仍为研究假设，不构成投资建议。`
  }
  const matched = secList.filter(c => matchValuationFilter(valuationF, c.valuation, c.marketRefresh) && (ratingF === '全部' || ratingOf(c) === ratingF) && (stageF === '全部' || researchStage(c) === stageF) && (reportF === 'all' || reportDates.status === 'loading' || reportKindOf(c) === reportF) && (!q.trim() || (c.name + c.code).toLowerCase().includes(q.trim().toLowerCase())))
  const shownCompanies = oldOrder ? matched : byGap(matched, gateOf)

  // 导出：公司、代码、评级、结论（当前筛选 / 全部）
  // 列表只带估值核心字段；导出的「综合估值」要完整记录（方法、来源、推导），点击时按市场加载完整估值表（已缓存则不再请求）
  const exportJson = async (list: typeof progList, label: string): Promise<void> => {
    const fullValuations = new Map(await Promise.all(Array.from(new Set(list.map(c => c.market))).map(async m => [m, await loadMarketValuations(m)] as const)))
    const rows = list.map(c => ({ 市场: marketLabel(c.market), 代码: c.code, 公司: c.name, 板块: c.sector, 分组: groupOf(c) ?? null, 评级: c.rating, 归类: ratingOf(c), 成熟度: RESEARCH_STAGE[researchStage(c)].label, 结论: c.headline, 综合估值: fullValuations.get(c.market)?.get(c.code) ?? c.valuation ?? null }))
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${label}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  // 待定：PE 等估值输入缺失，排在「低」之后
  const tierRank: Record<string, number> = { 高: 0, 中: 1, 低: 2, 待定: 3 }
  const moatTone = (l: string): Tone => (l.startsWith('宽') ? 'green' : l.startsWith('窄') ? 'blue' : 'gray')
  const tierTone = (t: string): Tone => (t === '高' ? 'green' : t === '中' ? 'blue' : t === '待定' ? 'orange' : 'gray')
  const lynchOf = (c: ListCompany): LynchInfo | undefined => lynchFor(lynch, c)
  const lynchBase = progList.filter(c => lynchOf(c))
  const lynchShown = lynchBase
    .filter(c => {
      const l = lynchOf(c) as LynchInfo
      return dcfOk(c) && (lType === '全部' || l.t === lType) && (lTier === '全部' || l.r === lTier) && (lMoat === '全部' || (l.m && l.m.l.startsWith(lMoat))) && (!q.trim() || (c.name + c.code).toLowerCase().includes(q.trim().toLowerCase()))
    })
    .sort((a, b) => {
      const la = lynchOf(a) as LynchInfo; const lb = lynchOf(b) as LynchInfo
      const d = (tierRank[la.r] ?? 4) - (tierRank[lb.r] ?? 4)
      if (d) return d
      const ma = la.m && la.m.n ? la.m.s / la.m.n : -1; const mb = lb.m && lb.m.n ? lb.m.s / lb.m.n : -1
      return mb - ma
    })
  const exportLynch = (): void => {
    const rows = lynchShown.map(c => { const l = lynchOf(c) as LynchInfo; return { 市场: marketLabel(c.market), 代码: c.code, 公司: c.name, 板块: c.sector, 分组: groupOf(c) ?? null, 林奇类型: l.t, 同类关注度: l.r, 护城河: l.m ? `${l.m.l}（${l.m.s}/${l.m.n}）` : '—', 结论: [l.v, ...l.w].filter(Boolean).join('；'), 站内评级: c.rating } })
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob)
    a.download = `${catMarket}-林奇-${lType}-${lTier}-${lMoat}-${new Date().toISOString().slice(0, 10)}.json`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const staleBadge = (c: ListCompany): React.ReactNode => {
    const f = reportDates.of(c)
    if (f.kind !== 'stale') return null
    return (
      <span className="rn-stale">
        <span className={badge('orange')}>{STALE_LABEL}</span>
        <small className="rn-small">财报 {f.report.date} · {researchDateText(f.research)}</small>
      </span>
    )
  }
  const chip = (on: boolean): string => (on ? 'ui-chip is-active' : 'ui-chip')
  // 慢加载时不要冒充「共 0 家 · 没有符合条件」（M2）
  const emptyHint = (n: number, pending: boolean = combinedLoading): React.ReactNode => {
    if (pending && n === 0) {
      return (
        <div className="rn-list-skel" role="status" aria-busy="true" aria-label={`正在加载${marketLabel(catMarket)}公司`}>
          <div className="skeleton-line rn-list-skel__heading" />
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="rn-list-skel__row">
              <div className="skeleton-line rn-list-skel__cell rn-list-skel__cell--code" />
              <div className="skeleton-line rn-list-skel__cell rn-list-skel__cell--name" />
              <div className="skeleton-line rn-list-skel__cell rn-list-skel__cell--rating" />
              <div className="skeleton-line rn-list-skel__cell rn-list-skel__cell--wide" />
            </div>
          ))}
        </div>
      )
    }
    if (n !== 0) return null
    return (
      <div className="rn-empty">
        没有符合当前筛选条件的公司{progPartial ? '（部分公司数据暂不可用，结果可能不完整）' : ''}。
        <button type="button" onClick={resetFilters} className="tool-btn tool-btn--primary">清除筛选</button>
      </div>
    )
  }

  const moreFilterCount = (progSector !== '全部' ? 1 : 0) + (progGroup !== '全部' ? 1 : 0) + (valuationF !== 'all' ? 1 : 0) + (stageF !== '全部' ? 1 : 0) + (reportF !== 'all' ? 1 : 0)
  const valuationLabel = VALUATION_FILTERS.find(f => f.id === valuationF)?.label ?? valuationF

  const renderLynch = (): JSX.Element => (
    <>
      <details className="ui-card rn-card rn-details">
        <summary className="rn-summary">分组规则（点开查看）：林奇六类 × 巴菲特式护城河财务证据</summary>
        <div>
          <p className="rn-text">回答的是「这家公司该用什么标准买」，与「评级列表」里的评级（现在价格有没有赔率）互补，两者独立计算，不互相覆盖。全部由脚本按统一规则算出，用于初筛，边界公司会分错。</p>
          <p className="rn-text"><b>类型（按顺序判定）</b>：① 周期：行业属强周期（利润单边高增、从谷底回升也仍算周期——周期股高位时 PE 最低），或近三个 TTM 窗口利润「先升后降/先降后升」且波动 ≥1.6 倍；② 困境反转：TTM 归母亏损/刚由亏转盈/利润从谷底回升 ≥1.3 倍，利润回到谷底前水平之上即视为反转完成、按增速重判；③ 资产：PB &lt;1 的非金融股、REIT（PB 回到 1 以上即按增速重判）；④ 快速增长：有效增速 ≥20% 且营收 ≥10%；⑤ 稳健：有效增速 8–20%；⑥ 缓慢增长：&lt;8%。有效增速 = 「近一年」与「两年年化」中较小者，要求持续性。</p>
          <p className="rn-text"><b>同类关注度</b>不是买卖评级：它只回答「按这一类公司该用的标准，当前价格算不算合理」，高/中/低只在同类型内比较，跨类型不能比（周期股的「高」与成长股的「高」标准不同）。判定方式：快速增长看 PEG（PE ÷ 增速，增速封顶 50%；&lt;1 高、1–1.5 中）；稳健看 PE（≤15 高、≤22 中）；缓慢增长只在低 PE 或高股息（港股有股息数据）时给「中」；周期按盈利位置、不看 PEG——三年高位或连续高增一律「低」（低 PE 往往是顶部信号），刚从低位回升给「中」，位置不明为「待定」；PE 缺失时关注度为「待定」，不按「低」处理；困境反转看杠杆与最近季度是否改善；资产型看 PB 折价。</p>
          <p className="rn-text"><b>护城河（仅财务证据）</b>：定价权（毛利率显著高于同行业）、毛利稳定、资本回报（ROE 三年持续 ≥15%）、盈利持续、财务稳健、需求韧性，通过率 ≥83% 为「宽护城河迹象」、≥60% 为「窄」。它只能检验品牌/网络效应/转换成本通常留下的财务痕迹，不能证明护城河本身；金融股部分项不适用，数据不足的项不计分。局限：增速用历史值而非预期；无 FCF、无股息（A 股/美股）、无存货数据；一次性项目只在明显时剔除。</p>
        </div>
      </details>
      <div className="rn-lynch-filters">
        <div className="ui-cluster" role="group" aria-label="林奇类型">
          <span className="rn-axis">林奇类型</span>
          {['全部', ...LYNCH_TYPES].map(t => (
            <button key={t} onClick={() => setLType(t)} className={chip(lType === t)} aria-pressed={lType === t}>{t} {t === '全部' ? lynchBase.length : lynchBase.filter(c => (lynchOf(c) as LynchInfo).t === t).length}</button>
          ))}
        </div>
        <div className="ui-cluster">
          <div className="ui-cluster" role="group" aria-label="同类关注度">
            <span className="rn-axis">同类关注度</span>
            {['全部', ...LYNCH_TIERS].map(t => <button key={t} onClick={() => setLTier(t)} className={chip(lTier === t)} aria-label={`关注度：${t}`} aria-pressed={lTier === t}>{t}</button>)}
          </div>
          <div className="ui-cluster" role="group" aria-label="护城河">
            <span className="rn-axis">护城河</span>
            {['全部', '宽', '窄'].map(t => <button key={t} onClick={() => setLMoat(t)} className={chip(lMoat === t)} aria-label={`护城河：${t}`} aria-pressed={lMoat === t}>{t}</button>)}
          </div>
        </div>
        <DcfFilterChips value={dcfF} onChange={setDcfF} className="ui-cluster" />
        <div className="ui-cluster">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索公司名称或代码" aria-label="搜索公司名称或代码" className="rn-search" />
          <button type="button" onClick={exportLynch} className="tool-btn">⬇ 导出当前（{lynchShown.length}）JSON</button>
        </div>
      </div>
      <div className="ui-card rn-card">
        <Table
          heads={['公司', '林奇类型', '同类估值关注度', '护城河', '关键指标', '林奇判断', 'DCF', '候选']}
          rows={lynchShown.slice(0, limit).map(c => {
            const l = lynchOf(c) as LynchInfo
            return [
              <span>{companyLink(c.market, c.code, `${c.name} ${c.code}`)}{staleBadge(c)}</span>,
              <span className={badge('gray')}>{l.t}</span>,
              <span className={badge(tierTone(l.r))}>{l.r}</span>,
              l.m ? <span className={badge(moatTone(l.m.l))}>{l.m.l.replace('迹象', '')} {l.m.s}/{l.m.n}</span> : '—',
              <LynchMetrics info={l} market={c.market} />,
              <span className="rn-cell-wide">{l.v || l.w.join('；')}{l.f.length ? <span className="rn-small rn-small--inline"> ⚠ {l.f[0]}</span> : null}</span>,
              <DcfCell market={c.market} code={c.code} name={c.name} tools={tools} />,
              <CandidateButton on={isCand(c)} onClick={() => toggleCand(c)} />,
            ]
          })}
        />
        {emptyHint(lynchShown.length, combinedLoading || lynchPending)}
        {lynchShown.length > limit && (
          <div className="rn-more">
            <button type="button" onClick={() => setLimit(l => l + 100)} className="tool-btn">显示更多（还有 {lynchShown.length - limit} 家）</button>
          </div>
        )}
        <p className="rn-footnote">默认按「同类关注度」再按护城河证据排序；点击公司进入分析页，页内有护城河各项证据。分类是脚本初筛，不构成投资建议。</p>
      </div>
    </>
  )

  const moreStep = isPhone() ? 20 : 100
  const renderProgress = (): JSX.Element => (
    <>
      <div className="ui-cluster rn-filters--primary" role="group" aria-label="搜索与评级">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索公司名称或代码" aria-label="搜索公司名称或代码" className="rn-search" />
        <span className="rn-axis">研究评级</span>
        {['全部', '优先关注', '条件关注', '观察', '回避', ...(catMarket === 'adr' || catMarket === 'hk' ? ['未估值'] : [])].map(r => (
          <button type="button" key={r} onClick={() => setRatingF(r)} className={chip(ratingF === r)} aria-pressed={ratingF === r}>
            {r} <span className="ui-chip__count">{r === '全部' ? secList.length : secList.filter(c => ratingOf(c) === r).length}</span>
          </button>
        ))}
      </div>
      {reportDates.status === 'failed' && <p className="rn-small" role="status">财报日期没有读全，未知可能偏多。</p>}

      {moreFilterCount > 0 && (
        <div className="rn-active-tags" aria-label="已生效筛选">
          <ul className="rn-active-tags__list">
            {progSector !== '全部' && (
              <li>
                <button type="button" className="rn-active-tag" onClick={() => updateParams({ sec: null })} aria-label={`移除行业筛选 ${progSector}`}>
                  行业：{progSector} <span aria-hidden="true">×</span>
                </button>
              </li>
            )}
            {progGroup !== '全部' && (
              <li>
                <button type="button" className="rn-active-tag" onClick={() => updateParams({ grp: null })} aria-label={`移除${groupLabel}筛选 ${progGroup}`}>
                  {groupLabel}：{progGroup} <span aria-hidden="true">×</span>
                </button>
              </li>
            )}
            {valuationF !== 'all' && (
              <li>
                <button type="button" className="rn-active-tag" onClick={() => setValuationF('all')} aria-label={`移除估值筛选 ${valuationLabel}`}>
                  {valuationLabel} <span aria-hidden="true">×</span>
                </button>
              </li>
            )}
            {stageF !== '全部' && (
              <li>
                <button type="button" className="rn-active-tag" onClick={() => setStageF('全部')} aria-label={`移除成熟度筛选 ${RESEARCH_STAGE[stageF].label}`}>
                  成熟度：{RESEARCH_STAGE[stageF].label} <span aria-hidden="true">×</span>
                </button>
              </li>
            )}
            {reportF !== 'all' && (
              <li>
                <button type="button" className="rn-active-tag" onClick={() => setReportF('all')} aria-label={`移除财报新旧筛选 ${REPORT_FILTER_LABEL[reportF]}`}>
                  财报：{REPORT_FILTER_LABEL[reportF]} <span aria-hidden="true">×</span>
                </button>
              </li>
            )}
          </ul>
          <button type="button" className="rn-clear-filters" onClick={resetFilters}>清除筛选</button>
        </div>
      )}

      <div className="rn-toolbar">
        <details className={`rn-more-filters${moreFilterCount > 0 ? ' has-active' : ''}`}>
          <summary className={`tool-btn rn-more-filters__sum${moreFilterCount > 0 ? ' is-active' : ''} summary-plain`}>
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span>更多筛选{moreFilterCount > 0 ? `（${moreFilterCount}）` : ''}</span>
            <span className="rn-more-preview">行业{progGroups.length > 0 ? `、${groupLabel}` : ''}、估值、成熟度、财报新旧</span>
            <ChevronDown size={16} className="rn-chev" aria-hidden="true" />
          </summary>
          <div className="rn-more-filters__body">
            <div className="ui-cluster rn-filters" role="group" aria-label="行业">
              <span className="rn-inline-label">行业</span>
              <div className="ui-cluster">
                {['全部', ...progSectors].map(sec => (
                  <button type="button" key={sec} onClick={() => updateParams({ sec: sec === '全部' ? null : sec })} className={chip(progSector === sec)} aria-pressed={progSector === sec}>
                    {sec} <span className="ui-chip__count">{sec === '全部' ? progList.length : progList.filter(c => c.sector === sec).length}</span>
                  </button>
                ))}
              </div>
            </div>
            {progGroups.length > 0 && (
              <div className="ui-cluster rn-filters" role="group" aria-label={groupLabel}>
                <span className="rn-inline-label">{groupLabel}</span>
                <div className="ui-cluster">
                  {['全部', ...progGroups].map(g => (
                    <button type="button" key={g} onClick={() => updateParams({ grp: g === '全部' ? null : g })} className={chip(progGroup === g)} aria-pressed={progGroup === g}>
                      {g} <span className="ui-chip__count">{g === '全部' ? progList.length : progList.filter(c => groupOf(c) === g).length}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="ui-cluster rn-filters" role="group" aria-label="财报新旧">
              <span className="rn-inline-label">财报新旧</span>
              <div className="ui-cluster">
                {REPORT_FILTERS.map(id => (
                  <button type="button" key={id} onClick={() => setReportF(id)} className={chip(reportF === id)} aria-pressed={reportF === id} disabled={id !== 'all' && reportDates.status === 'loading'}
                    title={id === 'stale' ? '最近一次财报晚于研究日期，评级与情景价没有纳入' : id === 'unknown' ? '缺研究日期或缺财报日期，无法比较' : undefined}>
                    {REPORT_FILTER_LABEL[id]} <span className="ui-chip__count">{id === 'all' ? secList.length : reportDates.status === 'loading' ? '…' : secList.filter(c => reportKindOf(c) === id).length}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="ui-cluster rn-filters">
              <span className="rn-inline-label">估值</span>
              <CompanyValuationFilterChips value={valuationF} onChange={setValuationF} hasPresent={hasPresentValuation(progList)} />
            </div>
            <div className="ui-cluster rn-filters" role="group" aria-label="研究成熟度">
              <span className="rn-inline-label">成熟度</span>
              <div className="ui-cluster">
                {(['全部', 'verified', 'draft', 'screen'] as const).map(id => (
                  <button type="button" key={id} onClick={() => setStageF(id)} className={chip(stageF === id)} aria-pressed={stageF === id} title={id === '全部' ? undefined : RESEARCH_STAGE[id].desc}>
                    {id === '全部' ? '全部' : RESEARCH_STAGE[id].label} <span className="ui-chip__count">{id === '全部' ? secList.length : secList.filter(c => researchStage(c) === id).length}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </details>
        <div className="rn-result-bar">
          <p className="rn-result-bar__count" aria-label={`${progPartial ? '已加载' : '共'} ${progList.length} 家${progPartial ? '（部分数据暂不可用）' : ''}，当前 ${shownCompanies.length} 家`}>
            <span className="rn-result-bar__count-full">{progPartial ? '已加载' : '共'} {progList.length} 家{progPartial ? '（部分数据暂不可用）' : ''}，当前 {shownCompanies.length} 家</span>
            <span className="rn-result-bar__count-short" aria-hidden="true">{shownCompanies.length} / {progList.length} 家</span>
          </p>
          <div className="rn-result-bar__actions rn-export-desktop">
            {[[`导出当前筛选（${shownCompanies.length}）`, shownCompanies, `${catMarket}-${progSector}-${ratingF}`], [`导出该市场全部（${progList.length}）`, progList, `${catMarket}-全部`]].map(([label, list, name]) => (
              <button type="button" key={label as string} onClick={() => { void exportJson(list as typeof progList, name as string) }} className="tool-btn rn-export-btn">
                ⬇ {label as string} JSON
              </button>
            ))}
          </div>
          <details className="rn-export-fold">
            <summary className="tool-btn rn-export-fold__sum summary-plain">
              导出
              <ChevronDown size={16} className="rn-chev" aria-hidden="true" />
            </summary>
            <div className="rn-export-fold__menu" role="group" aria-label="导出选项">
              {[[`导出当前筛选（${shownCompanies.length}）`, shownCompanies, `${catMarket}-${progSector}-${ratingF}`], [`导出该市场全部（${progList.length}）`, progList, `${catMarket}-全部`]].map(([label, list, name]) => (
                <button type="button" key={`m-${label as string}`} onClick={() => { void exportJson(list as typeof progList, name as string) }} className="tool-btn rn-export-btn">
                  ⬇ {label as string} JSON
                </button>
              ))}
            </div>
          </details>
        </div>
      </div>

      {matched.some(c => gateOf(c)) && (
        <p className="rn-order">
          {oldOrder ? '按原来的顺序排。' : '离便宜价近的排在前面，没重看过的在后面。'}
          <button type="button" className="rn-order__btn" onClick={() => setFilter({ so: oldOrder ? null : 'old' })}>{oldOrder ? '改成离便宜近的在前' : '换回原来的顺序'}</button>
        </p>
      )}
      <div className="ui-card rn-card">
        <Table
          className="rn-company-rows"
          heads={['公司', '评级', '一句话结论', '估值', '候选']}
          rows={shownCompanies.slice(0, limit).map(c => [
            <span>
              {companyLink(c.market, c.code, `${c.name} ${c.code}`)}
              <small className="rn-sector">{c.sector}</small>
              {(() => {
                const st = researchStage(c)
                return <span className={badge(st === 'verified' ? 'blue' : 'gray', 'rn-badge-inline')} title={RESEARCH_STAGE[st].desc}>{RESEARCH_STAGE[st].label}</span>
              })()}
              {staleBadge(c)}
              {catMarket === 'ndx' && (
                <span className={badge(c.market === 'ndx' ? 'blue' : 'gray', 'rn-badge-inline')}>
                  {c.market === 'ndx' ? '纳指新增' : c.market === 'us' ? '同属标普500' : '美股非标普'}
                </span>
              )}
            </span>,
            <span className={badge(toneOf(c.rating))} title={c.rating}>{shortRating(c.rating)}</span>,
            <details className="rn-cell-wide rn-headline"><summary className="summary-plain">{c.plainLead ?? c.headline}</summary>{c.plainLead && <p className="rn-headline__orig">原来的写法：{c.headline}</p>}</details>,
            <CompanyValuationCell company={c} cheap={gateOf(c)} />,
            <CandidateButton on={isCand(c)} onClick={() => toggleCand(c)} />,
          ])}
        />
        {emptyHint(shownCompanies.length)}
        {shownCompanies.length > limit && (
          <div className="rn-more">
            <button type="button" onClick={() => setLimit(l => l + moreStep)} className="tool-btn">再看 {Math.min(moreStep, shownCompanies.length - limit)} 家（已显示 {limit} / {shownCompanies.length}）</button>
          </div>
        )}
        <details className="rn-legend">
          <summary className="rn-legend__sum summary-plain">口径</summary>
          <p className="rn-hint">偏低 / 偏高仅对基准日现值按现价相对基准价显示，区间筛选同理；未定期限与未来情景不作现值判断，可单独筛选。情景区间是模型敏感性，不认证为今日内在价值；待核原因与完整推导可点击查看。原研究评级保留。</p>
          <p className="rn-footnote">
            点击公司名称进入该公司的分析页。公司名下面的小标签：「只粗筛过」是程序自动补的，还没细看；「初步估算」是估过价，但没核对最新公告；「数字核对过」是看过公司原文，估价仍是草稿。{(usLoading || cnLoading || hkLoading || adrLoading || ndxNewLoading) ? ' 正在加载补全公司…' : ''}
          </p>
        </details>
      </div>
    </>
  )

  const companyLink = (market: Market, code: string, label: string): React.ReactNode => {
    const exists = (market === 'us' ? usList : market === 'cn' ? cnList : market === 'adr' ? adrList : market === 'ndx' ? ndxNewList : hkList).some(c => c.code === code)
    const listUrl = `/research-notes?${params.toString()}`
    return exists
      ? <Link
          to={`/research-notes/${market}/${encodeURIComponent(code)}`}
          state={{ from: listUrl }}
          onClick={() => {
            try {
              sessionStorage.setItem('rn-scroll', JSON.stringify({ y: window.scrollY, key: listKeyOf(params), limit }))
            } catch { /* ignore */ }
          }}
          className="rn-link"
        >{label}</Link>
      : label
  }

  const watchView = (
    <div>
      <p role="note" className="section-archived">已舍弃：这一页是早期笔记里的具体买卖价位、催化剂与“潜力标的”，和书里“不荐股、不预测”的方法相悖，不再更新，仅留存档，不构成投资建议。研究对象请放进候选池，按书第37章37.4写决策记录。</p>
      <p className="rn-eyebrow">交易观察清单（存档）</p>
      {([['美股', '美股（含美股上市的 ADR）'], ['港股', '港股'], ['A股', 'A 股'], ['商品', '商品']] as [string, string][]).map(([m, title]) => (
        <div key={m} className="ui-card rn-card">
          <h3 className="rn-card-title">{title}</h3>
          <Table
            heads={['标的', '买入价位 / 条件', '卖出价位 / 条件', '核心催化剂与逻辑']}
            rows={tradeWatch.filter(t => t.market === m).map(t => [t.name, t.buy, t.sell, t.why])}
          />
        </div>
      ))}
      <div className="ui-card rn-card">
        <h3 className="rn-card-title">事件日历与时间窗口</h3>
        <Table heads={['标的 / 主题', '时间窗口', '备注']} rows={tradeEvents} />
      </div>
      <div className="ui-card rn-card">
        <h3 className="rn-card-title">港股观察标的（早期笔记存档）</h3>
        <Table heads={['标的', 'PE / 股息率', '分类', '适合风格', '核心看点']} rows={hkWatchTargets} />
      </div>
    </div>
  )

  const maxCount = Math.max(...sp500Sectors.map(s => s.count))

  // 旧链接 ?tab=pool 跳到独立的候选池页
  if (activeTab === 'pool') return <Navigate to="/candidates" replace />

  return (
    <Page className="rn-page">
      <PageTitle>公司研究</PageTitle>
      <PageTabs<TabId> label="公司研究栏目" value={activeTab} onChange={setActiveTab}
        items={tabs.map(t => ({
          id: t.id, label: t.label, icon: <t.icon size={14} />,
          group: t.id === 'watch' || t.id === 'notes' ? '笔记与存档' : '研究',
        }))} />
      {activeTab === 'lookup' && (
        <Suspense fallback={<div className="rn-hint" role="status">正在加载个股查询…</div>}>
          <StockLookup />
        </Suspense>
      )}
      {activeTab === 'companies' && view === 'list' && (
        combinedLoading || reportDates.status === 'loading'
          ? <div className="plain-card hold-height" style={hold(351, 244)} role="status">正在数哪些公司的结论还新…</div>
          : !progPartial && <PlainCard testId="rn-plain" {...libraryPlain(plainItems)}
              note={<>
                {cheapNow.length > 0 && <span className="rn-plain-cheap">按现有估价算便宜的：{cheapNow.map(({ c }) => <Link key={c.market + c.code} className="rn-link" to={`/research-notes/${c.market}/${encodeURIComponent(c.code)}`}>{c.name}</Link>)}</span>}
                股价每天会更新，评级不会跟着变。点公司名字，能看到结论是哪天写的。
              </>} />
      )}
      {activeTab === 'companies' && view === 'list' && <NearCheapCard />}
      {activeTab === 'companies' && (
        <div className="rn-info-bar">
          {!combinedLoading && <PageDataFreshness
            checkedAt={progList.map(c => c.marketRefresh?.checkedAt).filter(Boolean).sort().at(-1)}
            dataLabel="行情日期"
            dataDates={progList.map(c => c.marketRefresh?.priceDate)}
            researchAsOf={catMarket === 'ndx' ? NDX_ASOF : undefined}
          />}
          <div className="rn-info-bar__links">
            <Link to="/candidates" className="rn-link"><Star size={14} aria-hidden="true" /> 我的候选池 · <span aria-live="polite">{cand.items.length}</span> 家</Link>
            <Link to="/earnings" className="rn-link"><CalendarClock size={14} aria-hidden="true" /> 财报日历</Link>
          </div>
          {view !== 'list' && <details className="rn-info-bar__note">
            <summary className="rn-info-bar__note-sum summary-plain">
              <Info size={15} aria-hidden="true" />
              <span>行情更新不代表评级更新</span>
              <span className="rn-fold-hint">展开说明</span>
              <ChevronDown size={14} className="rn-chev" aria-hidden="true" />
            </summary>
            <p>打开公司详情，分别核对财报、行情和研究日期。模型假设需逐家复核。我的候选池可进估值、DCF、网格；财报日历列未来六周公司库财报日与这次要验证的事。</p>
          </details>}
        </div>
      )}

      {activeTab === 'companies' && progPartial && !combinedLoading && (
        <Callout tone="warn" title="部分公司数据暂不可用" className="rn-partial">
          程序化补全的公司数据这次没有取到，当前只列出已加载的 {progList.length} 家（手工研究页），不是该市场的完整名单，计数和筛选结果都会偏少。
          {' '}<button type="button" className="tool-btn" onClick={retryProg}>重试</button>
        </Callout>
      )}

      {/* 内容区 */}
      <div>

        {/* ── 配置笔记：投资框架 + 家庭组合 ── */}
        {activeTab === 'notes' && (
          <div>
            {hint(<>资产配置相关的 Notion 笔记，可对照<Link to="/investment-plan-2026" className="rn-link">作者计划示例</Link>阅读。个人预算请在<Link to="/invest/my-plan?view=local" className="rn-link">本机计划</Link>记录。</>)}
            <Segmented label="配置笔记" value={notesView} onChange={v => updateParams({ n: v === 'framework' ? null : v })}
              items={[...NOTE_VIEWS]} />
          </div>
        )}

        {activeTab === 'notes' && notesView === 'v6' && (
          <p role="note" className="section-archived">已舍弃：家庭组合 v6 是早期的配置笔记（含机会加仓扳机等规则），和书现行方案不一致，不再更新。配置以书第9章9.10「先用宽基搭底仓：三档模板」和投资计划为准，仅留存档。</p>
        )}

        {activeTab === 'notes' && notesView === 'framework' && (
          <div>
            <p className="rn-eyebrow">投资框架</p>
            <div className="ui-card rn-card rn-card--lead">
              {quote(philosophy.motto)}
              <div className="ui-stat-grid rn-stat-grid">
                {philosophy.structure.map(x => metricCard(`${x.label} · ${x.desc}`, x.pct))}
              </div>
            </div>

            {philosophy.images.map(img => {
              const src = `${import.meta.env.BASE_URL}images/philosophy/${img.file}`
              return (
                <div key={img.file} className="ui-card rn-card">
                  <h3 className="rn-card-title">{img.title}</h3>
                  <img
                    src={src}
                    alt={img.title}
                    loading="lazy"
                    onClick={() => setZoomImg({ src, title: img.title })}
                    className="rn-figure-img"
                  />
                  <p className="rn-text">{img.caption}（点击图片放大）</p>
                </div>
              )
            })}

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">被动层 · 压舱石（五格等权）</h3>
              <Table heads={['资产', '占比', '定位']} rows={philosophy.passive.map(r => [r[0], <span className={badge('blue')}>{r[1]}</span>, r[2]])} />
              <div className="rn-gap">
                {philosophy.rebalance.map((t, i) => checkRow(t, 'var(--system-green)', i))}
              </div>
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">现金流测算</h3>
              {philosophy.cashflow.map((t, i) => checkRow(t, 'var(--system-green)', i))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">主动层 · 发动机（四大场景）</h3>
              <Table heads={['场景', '要点']} rows={philosophy.active} />
              <h3 className="rn-card-title rn-card-title--sub">单笔交易闭环执行卡</h3>
              {philosophy.tradeCard.map((t, i) => flowStep(i + 1, t))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">主动层风控（铁律防爆仓）</h3>
              {philosophy.activeRisk.map((t, i) => checkRow(t, 'var(--system-red)', i, 'warn'))}
              <hr className="rn-rule" />
              <h3 className="rn-card-title">资金防火墙</h3>
              {philosophy.firewall.map((t, i) => checkRow(t, 'var(--system-orange)', i, 'warn'))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">共同纪律</h3>
              <div>{philosophy.discipline.map(t => <span key={t} className={badge('green')}>{t}</span>)}</div>
            </div>
            {disclaimer}
          </div>
        )}

        {activeTab === 'notes' && notesView === 'v6' && (
          <div>
            <p className="rn-eyebrow">{portfolioV6.title}</p>
            <div className="ui-card rn-card rn-card--lead">
              {quote(portfolioV6.oneLiner)}
              <div className="ui-stat-grid rn-stat-grid">
                {metricCard('股票占比', '64%')}
                {metricCard('防守占比', '36%')}
                {metricCard('再平衡阈值', '>7%')}
                {metricCard('股票硬顶', '71%')}
              </div>
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">配置表（300 万示例）</h3>
              <Table
                heads={['模块', '占比', '金额', '标的']}
                rows={portfolioV6.allocation.map(a => [a.module, <span className={badge('blue')}>{a.pct}%</span>, a.amount, a.target])}
              />
              <p className="rn-text">{portfolioV6.structure}</p>
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">组合外必备</h3>
              {portfolioV6.outside.map((t, i) => checkRow(t, 'var(--system-green)', i))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">日常操作</h3>
              {portfolioV6.operations.map((t, i) => flowStep(i + 1, t))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">机会加仓扳机</h3>
              <Table
                heads={['资产', '首次触发', '加档条件（二选一）', '子弹上限/轮']}
                rows={portfolioV6.triggers.map(t => [t.asset, t.first, t.next, t.bullets])}
              />
              <p className="rn-text">{portfolioV6.triggerRules}</p>
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">优点</h3>
              {portfolioV6.pros.map((t, i) => checkRow(t, 'var(--system-green)', i))}
              <hr className="rn-rule" />
              <h3 className="rn-card-title">缺点（接受了才建仓）</h3>
              {portfolioV6.cons.map((t, i) => checkRow(t, 'var(--system-orange)', i, 'warn'))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">注意点</h3>
              {portfolioV6.cautions.map((t, i) => checkRow(t, 'var(--system-red)', i, 'warn'))}
            </div>

            <div className="ui-card rn-card">
              <h3 className="rn-card-title">口诀</h3>
              {portfolioV6.mantra.map(t => <div key={t}>{quote(t)}</div>)}
            </div>
            {disclaimer}
          </div>
        )}

        {/* ── 研究方法：林奇两主线 + 巴菲特边界（features/research-method） ── */}
        {activeTab === 'method' && (
          <div>
            <InvestmentPageToc root={methodRef} min={5} label="方法目录" prefix="rm" />
            <div ref={methodRef}><ResearchMethod /></div>
            <p className="rn-disclaimer">主体摘自《正念投资》第15、18—24章，通用纪律整理自 Notion 个人笔记（{NOTION_SYNC_DATE}），仅为研究记录，不构成投资建议。</p>
          </div>
        )}

        {/* ── 观察价位 ── */}
        {activeTab === 'watch' && watchView}

        {/* ── 公司库 ── */}
        {activeTab === 'companies' && (
          <div>
            <details className="rn-notice-fold">
              <summary className="rn-notice-fold__sum summary-plain">
                <Info size={16} aria-hidden="true" />
                <span className="rn-notice-fold__text">个人研究笔记，不是买卖建议</span>
                <span className="rn-fold-hint">展开说明</span>
                <ChevronDown size={16} className="rn-chev" aria-hidden="true" />
              </summary>
              <ResearchNotice />
            </details>
            <div className="rn-library">
              <div className="rn-library__row">
                <span className="rn-axis">市场范围</span>
                <Segmented label="市场" value={catMarket} onChange={setCatMarket} items={[...MARKETS]} />
              </div>
              <div className="rn-library__row">
                <span className="rn-axis">研究视图</span>
                <div className="rn-views" role="group" aria-label="视图">
                  {COMPANY_VIEWS.map(({ id, label, description }) => {
                    const Icon = VIEW_ICONS[id]
                    return (
                      <button key={id} type="button" aria-label={label} aria-pressed={view === id} aria-describedby={`rn-view-${id}`}
                        onClick={() => updateParams({ v: id === 'list' ? null : id })}>
                        <Icon size={18} aria-hidden="true" />
                        <span>{label}</span>
                        <small id={`rn-view-${id}`}>{description}</small>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {catMarket === 'us' && (
              <div>
                {view === 'list' && renderProgress()}
                {view === 'lynch' && renderLynch()}
                {view === 'combined' && <CompanyCombined badgeOf={staleBadge} key={catMarket} companies={progList} lynch={lynch} ratingOf={ratingOf} loading={combinedLoading || lynchPending} isCandidate={isCand} onToggleCandidate={toggleCand} />}
                {view === 'overview' && (<div>
                <p className="rn-eyebrow">标普500 · 历史研究分组</p>
                <div className="ui-card rn-card">
                  <p className="rn-text">{sp500Note}</p>
                  {sp500Sectors.map(s => (
                    <div key={s.name} className="rn-bar">
                      <span className="rn-bar__label">{s.name}</span>
                      <div className="rn-bar__track" aria-hidden="true">
                        <div className="rn-bar__fill" style={{ width: `${(s.count / maxCount) * 100}%` }} />
                      </div>
                      <span className="rn-bar__count">{s.count}</span>
                    </div>
                  ))}
                </div>
                <div className="ui-card rn-card">
                  <h3 className="rn-card-title">已有公司研究记录（{usList.length} 条）</h3>
                  <div>
                    {usSectors.map(sec => (
                      <span key={sec} className={badge('blue')}>{sec} {usList.filter(c => c.sector === sec).length}</span>
                    ))}
                  </div>
                  <p className="rn-text">
                    点击下方研究进度里的公司名称，进入该公司的二级分析页。
                  </p>
                </div>
                <p className="rn-eyebrow rn-eyebrow--gap">研究进度</p>
                  <div className="ui-card rn-card">
                    <h3 className="rn-card-title">标普500 研究进度</h3>
                    <div className="ui-stat-grid rn-stat-grid">
                      {metricCard('已完成公司页', `${usList.length} 家`)}
                      {metricCard('医疗保健', `${healthProgress.total}+ 家`)}
                      {metricCard('金融', `${usList.filter(c => c.sector === '金融').length} 家`)}
                      {metricCard('可选消费', `${usList.filter(c => c.sector === '可选消费').length} 家`)}
                  {metricCard('日常消费', `${usList.filter(c => c.sector === '日常消费').length} 家`)}
                    </div>
                    <p className="rn-text">
                      统一基准赔率 = (Base−P)/(P−Bear)，先确认悲观价值低于现价，再比较约 2:1 门槛。上轮 ZTS/SPGI 情景缺少完整盈利与倍数桥接，PEP 的 2.3:1 属于乐观口径，因此原“仅三家达标”结论撤回。程序化补全中还有 AES、CINF、CVS、OMC、UHS 数值候选，公告复核后均需重建估值；详细处理见本页圆桌汇总。
                    </p>
                  </div>

                <div className="ui-card rn-card">
                  <h3 className="rn-card-title">覆盖范围</h3>
                  <p className="rn-text">{usCoverageNote}</p>
                </div>
                </div>)}
              </div>
            )}

            {catMarket === 'cn' && (
              <div>
                {view === 'list' && (combinedLoading && !progList.length ? emptyHint(0) : renderProgress())}
                {view === 'lynch' && renderLynch()}
                {view === 'combined' && <CompanyCombined badgeOf={staleBadge} key={catMarket} companies={progList} lynch={lynch} ratingOf={ratingOf} loading={combinedLoading || lynchPending} isCandidate={isCand} onToggleCandidate={toggleCand} />}
                {view === 'overview' && (<div>
                <p className="rn-eyebrow">沪深产业链</p>
                {cnChains.map(chain => (
                  <div key={chain.name} className="ui-card rn-card">
                    <h3 className="rn-card-title">{chain.name}</h3>
                    <Table heads={['环节', '核心标的']} rows={chain.rows} />
                    <div className="rn-gap">
                      <span className={badge('green')}>{chain.focus}</span>
                    </div>
                  </div>
                ))}

                <div className="ui-card rn-card">
                  <h3 className="rn-card-title">化工龙头排名</h3>
                  <Table
                    heads={['#', '公司', '层级', '动态PE', '结论', '核心依据']}
                    rows={chemRanking.map(c => [
                      c.rank,
                      companyLink('cn', c.code, `${c.name} ${c.code}`),
                      <span className={badge(c.tier === 'A' ? 'green' : c.tier === 'B' ? 'blue' : 'gray')}>{c.tier}层</span>,
                      c.pe,
                      <span className={badge('blue')}>{c.label}</span>,
                      c.why,
                    ])}
                  />
                </div>

                <div className="ui-card rn-card">
                  <h3 className="rn-card-title">新材料核心六家</h3>
                  <Table
                    heads={['#', '公司', '总分', '一句话依据']}
                    rows={newMaterialRanking.map(c => [c.rank, companyLink('cn', c.code, `${c.name} ${c.code}`), <span className={badge('green')}>{c.score}</span>, c.why])}
                  />
                </div>

                <p className="rn-eyebrow rn-eyebrow--gap">研究进度</p>
                  <div className="ui-card rn-card">
                    <h3 className="rn-card-title">综合排名（盈亏比 / 胜率 / 时间效率）</h3>
                    <Table
                      heads={['公司', '盈亏比', '胜率', '时间效率', '综合']}
                      rows={compositeRank.map(c => [c.name, c.risk, c.win, c.time, <span className={badge(c.total <= 3 ? 'green' : 'blue')}>{c.total}</span>])}
                    />
                  </div>

                <div className="ui-card rn-card">
                  <h3 className="rn-card-title">覆盖范围与「沪深500」的定义</h3>
                  <p className="rn-text">{cnCoverageNote}</p>
                </div>
                </div>)}
              </div>
            )}

            {catMarket === 'hk' && (
              <div>
                {view === 'list' && renderProgress()}
                {view === 'lynch' && renderLynch()}
                {view === 'combined' && <CompanyCombined badgeOf={staleBadge} key={catMarket} companies={progList} lynch={lynch} ratingOf={ratingOf} loading={combinedLoading || lynchPending} isCandidate={isCand} onToggleCandidate={toggleCand} />}
                {view === 'overview' && (
                  <div className="ui-card rn-card">
                    <h3 className="rn-card-title">港股覆盖说明</h3>
                    <p className="rn-text">{hkNote}</p>
                  </div>
                )}
              </div>
            )}
            {catMarket === 'adr' && (
              <div>
                {view === 'list' && renderProgress()}
                {view === 'lynch' && renderLynch()}
                {view === 'combined' && <CompanyCombined badgeOf={staleBadge} key={catMarket} companies={progList} lynch={lynch} ratingOf={ratingOf} loading={combinedLoading || lynchPending} isCandidate={isCand} onToggleCandidate={toggleCand} />}
                {view === 'overview' && (
                  <div className="ui-card rn-card">
                    <h3 className="rn-card-title">美股非标普 · 覆盖说明</h3>
                    <p className="rn-text">{adrNote}</p>
                    <a href={`${import.meta.env.BASE_URL}research/adr-2026-10-07/index.html`} target="_blank" rel="noreferrer" className="rn-link">查看四个分类、66家公司完整报告与一手来源</a>
                  </div>
                )}
              </div>
            )}
            {catMarket === 'ndx' && (
              <div>
                {view === 'list' && renderProgress()}
                {view === 'lynch' && renderLynch()}
                {view === 'combined' && <CompanyCombined badgeOf={staleBadge} key={catMarket} companies={progList} lynch={lynch} ratingOf={ratingOf} loading={combinedLoading || lynchPending} isCandidate={isCand} onToggleCandidate={toggleCand} />}
                {view === 'overview' && (
                  <div className="ui-card rn-card">
                    <h3 className="rn-card-title">纳指100 · 覆盖说明</h3>
                    <p className="rn-text">{ndxNote()}</p>
                  </div>
                )}
              </div>
            )}
            {disclaimer}
          </div>
        )}

      </div>

      {/* 图片放大 */}
      {zoomImg && (
        <div className="rn-zoom" onClick={() => setZoomImg(null)} role="dialog" aria-label={zoomImg.title}>
          <img src={zoomImg.src} alt={zoomImg.title} className="rn-zoom__img" />
          <p className="rn-zoom__hint">点击任意位置关闭</p>
        </div>
      )}

    </Page>
  )
}
