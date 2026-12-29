import { Details } from '../components/ui/Details'
import React, { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ListChecks, Microscope } from 'lucide-react'
import CandidatePool from '../components/CandidatePool'
import { PageTabs, PageTitle } from '../components/ui/PageTabs'
import { DcfCell, DcfFilterChips } from '../components/DcfCell'
import { DCF_FILTERS, matchDcfFilter, type DcfFilterId } from '../features/dcf/filter'
import { Page, PageDataFreshness, type DatasetFreshnessItem } from '../components/ui'
import { companyDatasetMeta, type Market } from '../data/companies'
import type { ListCompany as Company } from '../data/companyList'
import { autoDcfDatasetMeta } from '../features/dcf/autoDcf'
import { datasetFreshness } from '../utils/datasetEnvelope'
import { researchAlertReliable } from '../features/company-valuation/model'
import { localDay } from '../components/DecisionDialog'
import { isArchived, isReviewDue } from '../features/candidates/store'
import { candidateAlerts, priceAlertStates } from '../features/candidates/alerts'
import { addDays, priceObservations, SNOOZE_DAYS, VENUE_CURRENCY, type PriceObservation } from '../features/candidates/priceAlert'
import CandidateAlerts from '../components/CandidateAlerts'
import WeeklyChanges from '../components/WeeklyChanges'
import EarningsSoonList from '../components/EarningsSoonList'
import { useEarningsCalendar } from '../features/earnings/loadCalendar'
import type { ResearchSummary } from '../data/futureTrendsResearch'
import { useCandidates } from '../features/candidates/useCandidates'
import { autoDcfOf, dcfOf, MARKET_LABEL, researchToCandidate, toolProgress, venueOf } from '../features/candidates/links'
import { useToolSources } from '../features/candidates/useToolSources'
import MarketCompaniesLoader, { type MarketCompaniesSlice } from '../features/candidates/MarketCompaniesLoader'
import { marketsForTab, RESEARCH_US_MARKETS } from '../features/candidates/marketsNeeded'
import { hasCandidate } from '../features/candidates/store'
import { lookupByResearchKey } from '../features/candidates/identity'
import { ratingConflict } from '../features/research/rating'
import { useCompanyRatings } from '../features/research/companyRatings'
import '../styles/candidates.css'

type TabId = 'mine' | 'research'

const FutureTrendsPool = lazy(() => import('./FutureTrendsPool'))

export default function Candidates(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const tab: TabId = params.get('tab') === 'research' ? 'research' : 'mine'
  // /candidates?earnings=7：直达与首页相同的 7 日财报临近；其他值忽略，默认仍 14 日
  const earningsDays = params.get('earnings') === '7' ? 7 : 14
  const clearEarningsFilter = (): void => {
    const next = new URLSearchParams(params)
    next.delete('earnings')
    setParams(next, { replace: true })
  }
  // 切页签时只保留各自的筛选参数，避免「研究筛出」的 view/market 残留在「我的候选」；我的候选保留 earnings=7
  const setTab = (next: TabId): void => setParams(
    next === 'mine'
      ? (earningsDays === 7 ? { earnings: '7' } : {})
      : { tab: 'research' },
    { replace: true },
  )

  const cand = useCandidates(true)
  const neededMarkets = useMemo(() => marketsForTab(tab, cand.items), [tab, cand.items])
  const [slices, setSlices] = useState<Partial<Record<Market, MarketCompaniesSlice>>>({})
  const onMarketUpdate = useCallback((market: Market, slice: MarketCompaniesSlice | undefined) => {
    setSlices(prev => (prev[market] === slice ? prev : { ...prev, [market]: slice }))
  }, [])

  const companies = useMemo(() => {
    const out: Company[] = []
    for (const m of neededMarkets) {
      const list = slices[m]?.list
      if (list) out.push(...list)
    }
    return out
  }, [neededMarkets, slices])

  const usLists = useMemo(() => ({
    us: new Set((slices.us?.list ?? []).map(c => c.code)),
    ndx: new Set((slices.ndx?.list ?? []).map(c => c.code)),
  }), [slices.us, slices.ndx])

  const usMarketsLoading = tab === 'research' && RESEARCH_US_MARKETS.some(m => slices[m]?.loading !== false)

  // 从估值、DCF、网格页回来时重新读取本机记录，进度立即更新
  const tools = useToolSources()

  const dcfF = DCF_FILTERS.find(f => f.id === params.get('dcf'))?.id ?? 'all'
  const setDcfF = (value: DcfFilterId): void => {
    const next = new URLSearchParams(params)
    if (value === 'all') next.delete('dcf')
    else next.set('dcf', value)
    next.delete('page')
    setParams(next)
  }
  const activeItems = cand.items.filter(i => !isArchived(i))
  const valued = activeItems.filter(i => { const p = toolProgress(i.market, i.code, tools); return p.dcf || p.valuation }).length
  const today = localDay()
  const due = activeItems.filter(i => isReviewDue(i, today)).length
  const recorded = activeItems.filter(i => i.decisions?.length).length
  // 价位提醒的另一个价格来源：公司页价格锚点（带行情日期）；自动 DCF 预填库的现价由 alerts.ts 自己读
  const anchorPrices = useMemo(() => new Map<string, PriceObservation[]>(companies.filter(c => c.marketRefresh).map(c => [`${c.market}:${c.code}`,
    priceObservations({ venueCurrency: VENUE_CURRENCY[venueOf(c.market)], marketRefresh: c.marketRefresh })])), [companies])
  const valuationReliabilityByCode = useMemo(() => new Map(companies.filter(c => c.valuation).map(c => {
    const refreshed = c.marketRefresh?.tradability === 'unverified' ? undefined : c.marketRefresh
    return [`${c.market}:${c.code}`, researchAlertReliable(c.valuation!, refreshed)] as const
  })), [companies])
  const alerts = useMemo(() => candidateAlerts(cand.items.filter(i => !isArchived(i)), tools, today, new Map(companies.map(c => [`${c.market}:${c.code}`, c.rating])), anchorPrices, valuationReliabilityByCode), [cand.items, tools, today, companies, anchorPrices, valuationReliabilityByCode])
  // 本周变化里的「本周触及条件价」：与今日待处理同一价格来源（自动 DCF 预填库收盘价 + 公司页价格锚点）
  const weeklyObservations = useMemo(() => new Map<string, PriceObservation[]>(cand.items.filter(i => i.alert).map(i => [`${i.market}:${i.code}`, [
    ...priceObservations({ venueCurrency: VENUE_CURRENCY[venueOf(i.market)], autoDcf: autoDcfOf(i.market, i.code, tools) }), ...(lookupByResearchKey(anchorPrices, i) ?? []),
  ]])), [cand.items, tools, anchorPrices])
  const alertStates = useMemo(() => priceAlertStates(cand.items, tools, today, anchorPrices, valuationReliabilityByCode), [cand.items, tools, today, anchorPrices, valuationReliabilityByCode])
  const pausedAlerts = [...alertStates.values()].filter(r => r.status === 'skipped' && (r.reason === 'stale' || r.reason === 'currency-mismatch' || r.reason === 'no-price' || r.reason === 'valuation-unreliable')).length
  const pendingLibraries = neededMarkets.filter(m => slices[m]?.loading !== false).map(m => MARKET_LABEL[m])
  const failedLibraries = neededMarkets.filter(m => slices[m]?.failed).map(m => MARKET_LABEL[m])
  const alertCoverage = [
    pendingLibraries.length && `正在读取${pendingLibraries.join('、')}公司资料。`,
    failedLibraries.length && `${failedLibraries.join('、')}公司资料未能读取。`,
    !tools.auto ? '正在读取电脑估价。' : !tools.auto.size && '暂时没有电脑估价数据。',
  ].filter(Boolean).join('')
  const emptyMine = tab === 'mine' && !cand.items.length && !cand.corrupt && !cand.localError
    && (cand.state === 'no-token' || cand.state === 'synced')
  // 数据日期与是否过期：公司库行情（cn.json 等的统一外壳）与自动 DCF 摘要（dcf-auto.json）
  const freshnessItems = useMemo<DatasetFreshnessItem[]>(() => {
    const out: DatasetFreshnessItem[] = []
    for (const m of neededMarkets) {
      const slice = slices[m]
      if (!slice || slice.loading) continue
      if (slice.failed) { out.push({ label: `${MARKET_LABEL[m]}行情`, freshness: null, error: '公司资料未能读取' }); continue }
      const meta = companyDatasetMeta(m)
      if (meta) out.push({ label: `${MARKET_LABEL[m]}行情`, freshness: datasetFreshness(meta) })
    }
    const auto = tools.auto ? autoDcfDatasetMeta() : null
    if (auto) out.push({ label: '电脑估价用的股价', freshness: datasetFreshness(auto) })
    return out
  }, [neededMarkets, slices, tools.auto])
  // 财报临近：与「本周变化」的下周财报共用一次 earnings-calendar.json 请求（模块级缓存）
  const { cal: earningsCal, loading: earningsLoading } = useEarningsCalendar(tab === 'mine' && activeItems.length > 0)

  // 研究筛出按 DCF 筛选：对应不上四个市场的公司没有 DCF 记录，只在「全部」和「未算」里出现
  const dcfFilter = (r: ResearchSummary): boolean => {
    if (dcfF === 'all') return true
    const t = researchToCandidate(r, usLists)
    return matchDcfFilter(dcfF, t ? dcfOf(t.market, t.code, tools) : undefined)
  }

  // 主题研究与公司库评级倾向相反时（一边回避、一边观察及以上）标出，以公司库为准
  const libraryRatings = useCompanyRatings(tab === 'research')
  const addAction = (r: ResearchSummary): React.ReactNode => {
    const target = researchToCandidate(r, usLists)
    if (!target) return <span className="cand-add cand-add--off" title="目前只支持美股、港股与 A 股">该市场暂不支持</span>
    const on = hasCandidate(cand.items, target.market, target.code)
    const conflict = ratingConflict(libraryRatings?.get(`${target.market}:${target.code}`), r.rating)
    return (
      <>
      {conflict && <small className="cand-rating-conflict" role="note" title={conflict.message}>评级冲突：公司库「{conflict.primary.label}」，以公司库为准</small>}
      <DcfCell market={target.market} code={target.code} name={r.name} tools={tools} />
      <button type="button" className="cand-add" aria-pressed={on} aria-label={`${on ? '移出我的池' : '加入我的池'} ${r.name}`}
        onClick={() => cand.toggle(target.market, target.code)}>
        {on ? '✓ 已在我的池' : '＋ 加入我的池'}
        <span className="visually-hidden">（{MARKET_LABEL[target.market]}）</span>
      </button>
      </>
    )
  }

  return (
    <Page className="cand-page">
      {neededMarkets.map(m => (
        <MarketCompaniesLoader key={m} market={m} onUpdate={onMarketUpdate} />
      ))}
      <PageTitle>候选池</PageTitle>
      {!emptyMine && <PageDataFreshness datasets={freshnessItems} />}
      {tab !== 'mine' ? (
        <p className="cand-lead">筛选结果只提供研究线索，加入后才会出现在你的候选池。查看<Link to="/investment-plan-2026?tab=screening">作者示例 · 选股流程</Link>。</p>
      ) : emptyMine ? (
        <p className="cand-lead" data-testid="cand-summary">这里放你想跟踪的公司。现在名单是空的，不用操作。想到哪家，再去「公司研究」添加。</p>
      ) : cand.items.length > 0 && (
        <p className="cand-lead">这里是你自己挑出来、想盯着的公司。股价或财报有变化时，先看当初的理由还成不成立，再对照<Link to="/invest/my-plan?view=local">我的计划</Link>。<Link to="/invest/decision-quality">回头看判断对不对</Link></p>
      )}

      <PageTabs label="候选池视图" value={tab} onChange={setTab} items={[
        { id: 'mine', label: `我的候选 · ${activeItems.length}`, icon: <ListChecks size={14} /> },
        { id: 'research', label: '研究筛出', icon: <Microscope size={14} /> },
      ]} />

      {tab === 'mine' && activeItems.length > 0 ? (
        <dl className="cand-stats" aria-label="候选池概况">
          <div><dt>我的候选</dt><dd>{activeItems.length}<small> 家</small></dd></div>
          <div><dt>已做估值</dt><dd>{valued}<small> / {activeItems.length}</small></dd></div>
          <div><dt>有决策记录</dt><dd>{recorded}<small> / {activeItems.length}</small></dd></div>
          <div className={due ? 'is-due' : undefined}><dt>到期待复查</dt><dd>{due}<small> 家</small></dd></div>
        </dl>
      ) : null}

      {tab === 'mine' ? (
        <>
          {cand.corrupt && (
            <p className="rn-warn-text" role="alert">记录损坏，未改写。请先复制原始数据，或导入备份恢复。</p>
          )}
          {cand.items.length === 0 && !cand.corrupt && (cand.state === 'syncing' ? (
            <p className="cand-buyable" role="status">正在同步候选…</p>
          ) : (
            <section className="cand-empty" aria-label="空候选池">
              <p className="cand-lead"><Link to="/invest/my-plan?view=local">我的计划</Link> · <Link to="/invest/decision-quality">回头看判断对不对</Link></p>
              <div className="cand-empty__actions">
                <Link to="/research-notes" className="tool-btn tool-btn--primary">去公司研究挑公司</Link>
                <button type="button" className="tool-btn" onClick={() => setTab('research')}>看研究筛出的公司</button>
              </div>
            </section>
          ))}
          <Details foldId="guide" className="cand-guide">
            <summary>加进来以后怎么用（四步）</summary>
            <ol className="cand-flow ui-tones" aria-label="使用流程">
              <li><strong>查资料</strong>从<Link to="/research-notes">公司研究</Link>或「研究筛出」把公司加进来，看看生意和财报有没有变。</li>
              <li><strong>估价钱</strong>点公司旁的「估值」或「DCF」，让电脑算算值多少钱，公司会自动填好。</li>
              <li><strong>写理由</strong>写下为什么看好、什么情况说明你错了、哪天再看一次。</li>
              <li><strong>回头看</strong>到日子了对照<Link to="/earnings">财报日历</Link>，写下看法变没变、为什么。</li>
            </ol>
          </Details>
          {cand.items.length > 0 && pendingLibraries.length > 0 && (
            <p className="cand-buyable" role="status">正在加载公司资料…</p>
          )}
          {activeItems.length > 0 && (
            <EarningsSoonList
              items={activeItems}
              cal={earningsCal}
              days={earningsDays}
              loading={earningsLoading}
              onClearFilter={earningsDays === 7 ? clearEarningsFilter : undefined}
            />
          )}
          {activeItems.length > 0 && <CandidateAlerts alerts={alerts} companies={companies} paused={pausedAlerts} coverage={alertCoverage}
            onSeen={a => cand.markAlertSeen(a.market, a.code)} onSnooze={a => cand.snoozeAlert(a.market, a.code, addDays(today, SNOOZE_DAYS))} />}
          {activeItems.length > 0 && <WeeklyChanges items={activeItems} companies={companies} observations={weeklyObservations} />}
          <CandidatePool items={cand.items} companies={companies} companiesLoading={pendingLibraries.length > 0} tools={tools} state={cand.state} message={cand.message} localError={cand.localError} onRetryLocal={cand.retryLocal}
            onMove={cand.move} onArchive={(i, reason, note) => cand.archive(i.market, i.code, reason, note)} onRestore={i => cand.restore(i.market, i.code)} onRemove={i => cand.remove(i.market, i.code)} onDecision={(i, r) => cand.addDecision(i.market, i.code, r)} onNote={(i, t) => cand.setNote(i.market, i.code, t)}
            onClear={cand.clear} onConnect={cand.connect} onRetry={cand.retry}
            onAlert={(i, rule) => cand.setAlert(i.market, i.code, rule)} alertStates={alertStates}
            corrupt={cand.corrupt} corruptRaw={cand.corruptRaw} onImport={cand.importList} />
        </>
      ) : (
        <div className="cand-research">
          {cand.localError && <p role="alert" className="rn-warn-text">{cand.localError} <button type="button" className="tool-btn" onClick={cand.retryLocal}>重试本机保存</button></p>}
          <Suspense fallback={<p className="cand-buyable" role="status">正在加载…</p>}>
            <FutureTrendsPool loading={usMarketsLoading} action={addAction} filter={dcfFilter} toolbar={<div className="ui-cluster"><DcfFilterChips value={dcfF} onChange={setDcfF} className="ui-cluster" /></div>} />
          </Suspense>
        </div>
      )}
    </Page>
  )
}
