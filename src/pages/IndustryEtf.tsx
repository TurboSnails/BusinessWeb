import { hold } from '../utils/hold'
import { useWide } from '../hooks/useWide'
import { glueNumbers } from '../utils/plainWrap'
import InvestmentOutline from '../components/InvestmentOutline'
import React, { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, SearchX } from 'lucide-react'
import { PageTitle } from '../components/ui/PageTabs'
import { EmptyState, Page } from '../components/ui'
import PlainCard, { type PlainRow } from '../components/PlainCard'
import { ETF_TECHNICAL_FILE, useEtfTechnicalState } from '../data/etfTechnical'
import { INDUSTRY_GROUPS, TOTAL_ETF_COUNT } from '../data/industryEtf'
import '../styles/etf-notes.css'
import { useMediaQuery } from '../features/master-holdings/useLayout'
import CrossBorderPremium from '../features/etf-list/CrossBorderPremium'
import { PRICEY, premiumList, usePremiumFile } from '../features/etf-list/premium'
import EtfListTable from '../features/etf-list/EtfListTable'
import EtfListToolbar, { type SectionOption } from '../features/etf-list/EtfListToolbar'
import EtfOverview, { EtfHowToRead } from '../features/etf-list/EtfOverview'
import {
  BOND_FUNDS, DEFAULT_FILTERS, OTHER_ETFS, SECTION_BOND, SECTION_BROAD, SECTION_OTHER,
  buildRows, filterRows, joinTech, matchesQuery, matchesSection, nextSort, sortRows, summarize,
  type EtfFilters, type EtfSummary, type EtfView, type SortKey, type SortState, type TrendStatus,
} from '../features/etf-list/model'

const ROWS = buildRows()
const BROAD_COUNT = ROWS.filter(r => r.category === 'broad').length

type SectionDef = { id: string; title: string; level: 2 | 3; profileLabel: string; note?: string }
const TOP_SECTIONS: SectionDef[] = [
  { id: SECTION_BROAD.id, title: '宽基 ETF 清单', level: 2, profileLabel: '跟踪指数' },
  { id: SECTION_OTHER.id, title: SECTION_OTHER.name, level: 2, profileLabel: '类别' },
  {
    id: SECTION_BOND.id, title: SECTION_BOND.name, level: 2, profileLabel: '类别',
    note: '净值为实际披露净值（分红再投资口径），按披露日计算，不用估算净值。债基净值走势平滑，RSI 常年偏高，「超买」不等于该卖出，技术指标对债基参考价值有限。',
  },
]
const GROUP_SECTIONS: SectionDef[] = INDUSTRY_GROUPS.map(g => ({ id: g.id, title: g.name, level: 3, profileLabel: '权重分布' }))

const SECTION_OPTIONS: SectionOption[] = [
  { value: 'all', label: '全部', count: ROWS.length },
  { value: SECTION_BROAD.id, label: SECTION_BROAD.name, count: BROAD_COUNT },
  { value: SECTION_OTHER.id, label: '策略/商品/货币 ETF', count: OTHER_ETFS.length },
  { value: SECTION_BOND.id, label: SECTION_BOND.name, count: BOND_FUNDS.length },
  { value: 'industry', label: '行业 ETF（全部）', count: TOTAL_ETF_COUNT },
  ...INDUSTRY_GROUPS.map(g => ({ value: g.id, label: g.name, count: g.items.length, indent: true })),
]

/** 概览里点板块名 → 分类筛选值 */
const groupToSection = (name: string): string =>
  name === '宽基' ? SECTION_BROAD.id : INDUSTRY_GROUPS.find(g => g.name === name)?.id ?? 'all'

/** 「2 只往上，8 只没方向，6 只往下」；不判断走势的（货币 ETF）不数 */
const trendMix = (views: EtfView[]): string =>
  ([['up', '往上'], ['sideways', '没方向'], ['down', '往下']] as const)
    .map(([status, word]) => [views.filter(v => v.trend.status === status).length, word] as const)
    .filter(([n]) => n > 0).map(([n, word]) => `${n} 只${word}`).join('，')

/** 页顶结论：行情没读到时不下结论 */
function TodayCard({ summary, status, premium }: { summary: EtfSummary; status: 'loading' | 'ready' | 'error'; premium: PlainRow }): JSX.Element {
  if (status === 'loading') return <PlainCard testId="etf-plain" tone="missing" title="正在读取最新行情…" action="等数据读完再看。" rows={[]} />
  const { counted, up, sideways, down, groups } = summary
  if (status === 'error' || counted === 0) {
    return <PlainCard testId="etf-plain" tone="missing" title="最新行情没读到，现在看不出涨跌" action="先别按这页下判断，过一会儿再来看。" rows={[premium]} />
  }
  const rows: PlainRow[] = groups.length > 1 ? [
    { id: 'strong', label: '近 20 日最强', word: groups[0].name, tone: 'mid' },
    { id: 'weak', label: '近 20 日最弱', word: groups[groups.length - 1].name, tone: 'mid' },
  ] : []
  return <PlainCard testId="etf-plain" title={`清单共 ${ROWS.length} 只，其中 ${counted} 只纳入下方走势统计`}
    action={<>{glueNumbers(`${up} 只往上，${sideways} 只没方向，${down} 只往下。`)}这页只看走势，不用照着买卖。要买海外基金，先看有没有加价。</>} rows={[...rows, premium]}
    note={`数据到 ${summary.asOf}。走势不代表贵不贵。`} />
}

/** open：默认收起，只看标题和走势汇总（平板上宽基那组开着，电脑上全部开着）；筛选、排序过就全部打开。换状态靠外层 key 重建，中间手动开合不受影响 */
function ListSection({ def, views, premiums, sort, onSort, asOf, open }: {
  def: SectionDef; views: EtfView[]; premiums: ReadonlyMap<string, number>; sort: SortState; onSort(key: SortKey): void; asOf: string | null; open: boolean
}): JSX.Element {
  const Heading = def.level === 2 ? 'h2' : 'h3'
  const mix = trendMix(views)
  return (
    <section id={def.id} className="industry-group-section" aria-labelledby={`${def.id}-title`}>
      <details className="industry-group-card" open={open} data-outline-open="">
        <summary className="summary-plain industry-group-header">
          <Heading id={`${def.id}-title`} className="industry-group-title">{def.title}</Heading>
          <span className="industry-group-count">{views.length} 只</span>
          <ChevronDown className="industry-group-chevron" size={18} aria-hidden="true" />
          {mix && <span className="industry-group-mix">{mix}</span>}
        </summary>
        <EtfListTable label={def.title} views={views} premiums={premiums} sort={sort} onSort={onSort} asOf={asOf} profileLabel={def.profileLabel} />
        {def.note && <p className="etf-other-note etf-section-note">{def.note}</p>}
      </details>
    </section>
  )
}

export default function IndustryEtf(): JSX.Element {
  const { map: tech, status, retry } = useEtfTechnicalState()
  const premiumFile = usePremiumFile()
  const premiums = useMemo(() => new Map(premiumList(premiumFile.data?.data).map(p => [p.code, p.premium])), [premiumFile.data])
  const priceyCount = [...premiums.values()].filter(p => p > PRICEY).length
  const premiumRow: PlainRow = { id: 'premium', label: '海外基金加价', ...(
    premiumFile.loading && !premiumFile.data ? { word: '正在读取', tone: 'missing' as const }
      : premiumFile.error || premiums.size === 0 ? { word: '没读到，看不出', tone: 'missing' as const }
        : priceyCount ? { word: `${priceyCount} 只在加价卖，先别买`, tone: 'bad' as const }
          : { word: '没有明显加价', tone: 'good' as const }) }
  const [filters, setFilters] = useState<EtfFilters>(DEFAULT_FILTERS)
  const [sort, setSort] = useState<SortState>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const phone = useMediaQuery('(max-width: 767px)')
  const wide = useWide()
  const touched = sort !== null || filters.q !== '' || filters.section !== 'all' || filters.trend !== 'all'
  const openOf = (id: string): boolean => touched || wide || (!phone && id === TOP_SECTIONS[0].id)

  const views = useMemo(() => joinTech(ROWS, tech), [tech])
  const summary = useMemo(() => summarize(views), [views])
  const visible = useMemo(() => sortRows(filterRows(views, filters), sort), [views, filters, sort])
  const trendCounts = useMemo(() => {
    const base = views.filter(v => matchesSection(v, filters.section) && matchesQuery(v, filters.q))
    const n = (s: TrendStatus) => base.filter(v => v.trend.status === s).length
    return { all: base.length, up: n('up'), sideways: n('sideways'), down: n('down'), na: n('na') }
  }, [views, filters.section, filters.q])

  const bySection = (id: string) => visible.filter(v => v.sectionId === id)
  const onHeaderSort = (key: SortKey) => setSort(cur => nextSort(cur, key))
  const pickGroup = (name: string) => {
    setFilters(f => ({ ...f, section: groupToSection(name) }))
    listRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }
  const groupViews = GROUP_SECTIONS.map(def => ({ def, rows: bySection(def.id) })).filter(g => g.rows.length > 0)
  const industryShown = groupViews.reduce((s, g) => s + g.rows.length, 0)

  return (
    <Page className="industry-etf-page">
      <PageTitle>ETF 与债券基金清单</PageTitle>
      <p className="industry-etf-meta" role="note">
        共 {BROAD_COUNT + OTHER_ETFS.length + BOND_FUNDS.length + TOTAL_ETF_COUNT} 只：宽基 {BROAD_COUNT} · 行业 {TOTAL_ETF_COUNT}（{INDUSTRY_GROUPS.length} 组）· 策略商品货币 {OTHER_ETFS.length} · 场外债基 {BOND_FUNDS.length}。
        各类 ETF 的区别见<Link to="/invest/etf">类型与风险</Link>。仅供研究，不构成投资建议。
      </p>

      <div className={status === 'loading' ? 'hold-height' : undefined} style={hold(371, 231)}><TodayCard summary={summary} status={status} premium={premiumRow} /></div>
      <EtfOverview summary={summary} status={status} onRetry={retry} onPickGroup={pickGroup} />
      <CrossBorderPremium state={premiumFile} />
      <EtfHowToRead />

      <InvestmentOutline label="基金清单目录" items={[
        { id: 'etf-filter', label: '筛选' },
        ...TOP_SECTIONS.filter(def => bySection(def.id).length).map(def => ({ id: def.id, label: def.title })),
        ...(groupViews.length ? [{ id: 'industry-etf', label: '行业 ETF' }] : []),
        { id: 'etf-method', label: '指标依据' },
      ]} />
      <div id="etf-filter" ref={listRef} className="etf-list-anchor">
        <p className="etf-other-note">{filters.q !== '' || filters.section !== 'all' ? '清单包含场外债基。当前数量只算符合搜索和分类的基金。' : `下面的数比上面多，是因为把场外债基也算进来了（${BOND_FUNDS.length} 只）。场外债基不在股市里交易，要在基金平台买。${trendCounts.na ? `另有 ${trendCounts.na} 只看不出走势，只算在「全部」里。` : ''}`}</p>
        <EtfListToolbar
          filters={filters}
          onChange={setFilters}
          sort={sort}
          onSort={setSort}
          sections={SECTION_OPTIONS}
          trendCounts={trendCounts}
          shown={visible.length}
          total={views.length}
        />
      </div>

      {visible.length === 0 && (
        <div className="etf-empty">
          <EmptyState
            icon={<SearchX size={28} />}
            title="没有符合条件的基金"
            action={<button type="button" className="etf-linkbtn" onClick={() => { setFilters(DEFAULT_FILTERS); setSort(null) }}>清除筛选</button>}
          >
            换个关键词，或把走势、分类改回「全部」试试。
          </EmptyState>
        </div>
      )}

      {TOP_SECTIONS.map(def => {
        const rows = bySection(def.id)
        return rows.length > 0 ? <ListSection key={`${def.id}${openOf(def.id)}`} open={openOf(def.id)} def={def} views={rows} premiums={premiums} sort={sort} onSort={onHeaderSort} asOf={summary.asOf} /> : null
      })}

      {groupViews.length > 0 && (
        <section id="industry-etf" className="industry-etf-main-section" aria-labelledby="industry-etf-main-title">
          <div className="industry-etf-main-header">
            <h2 id="industry-etf-main-title" className="industry-etf-main-title">行业 ETF</h2>
            <span className="industry-etf-main-count">
              {industryShown === TOTAL_ETF_COUNT
                ? `${INDUSTRY_GROUPS.length} 个二级行业组 · 共 ${TOTAL_ETF_COUNT} 只 ETF`
                : `显示 ${groupViews.length} 个行业组 · ${industryShown} / ${TOTAL_ETF_COUNT} 只 ETF`}
            </span>
          </div>
          {groupViews.map(({ def, rows }) => (
            <ListSection key={`${def.id}${openOf(def.id)}`} open={openOf(def.id)} def={def} views={rows} premiums={premiums} sort={sort} onSort={onHeaderSort} asOf={summary.asOf} />
          ))}
        </section>
      )}

      <section id="etf-method" className="industry-group-section" aria-labelledby="etf-method-title">
        <details className="industry-group-card etf-method" data-outline-open="">
          <summary className="summary-plain industry-group-header">
            <h2 id="etf-method-title" className="industry-group-title">指标依据</h2>
            <ChevronDown className="industry-group-chevron industry-group-chevron--end" size={18} aria-hidden="true" />
            <span className="industry-group-mix">「往上」「往下」是怎么算出来的，数字从哪来</span>
          </summary>
          <ul>
            <li><strong>走势标签</strong>：周线均线多头且日线不是空头为「往上」；周线均线空头且日线不是多头为「往下」；其余为「没方向」。日线与周线方向不一致时，另标「短期转强 / 转弱 / 回调 / 反弹」。货币 ETF 不判断。</li>
            <li><strong>均线</strong>：收盘价 &gt; MA5 &gt; MA10 &gt; MA20 为多头，反之为空头，其余为震荡；K 线不足 20 根不判断。</li>
            <li><strong>MACD</strong>：DIF = EMA12 − EMA26，DEA = EMA9(DIF)，柱 = 2 × (DIF − DEA)；DIF 在 DEA 之上为偏多，之下为偏空。</li>
            <li><strong>RSI</strong>：Wilder 14 周期；≥70 超买，≤30 超卖。债基净值走势平滑，RSI 常年偏高，参考价值有限。</li>
            <li><strong>周线、月线</strong>：由日线聚合，周线按周五收盘完成，月线本月未结束时随行情变化，悬停标签可看是否已完成。</li>
            <li><strong>行业 ETF 的权重分布</strong>：权重日期与行情日期分开标注。前十分组按主要业务归类，可能只覆盖部分成分。指数分组占指数总权重，基金分组占基金净值。计算依据见各只基金的研究笔记。</li>
            <li><strong>近 20 日</strong>：最近 20 个交易日的收盘价涨跌幅；板块平均为该组 ETF 的简单平均。</li>
            <li><strong>数据来源</strong>：ETF 为腾讯行情前复权日线（无复权数据时用不复权）；场外债基为天天基金披露净值，按实际披露日计算，不用估算净值。</li>
          </ul>
          <p className="etf-other-note">技术指标只描述价格走势，不判断估值高低，也不构成投资建议。<a href={`${import.meta.env.BASE_URL}data/${ETF_TECHNICAL_FILE}`} target="_blank" rel="noopener noreferrer">查看行情复算数据 ↗</a></p>
        </details>
      </section>
    </Page>
  )
}
