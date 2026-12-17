import React, { useEffect, useState } from 'react'
import { CircleHelp, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Segmented } from '../../components/ui/PageTabs'
import { INDICATORS, stageFromSnapshot } from '../macro/indicators'
import { checkQuality } from '../macro/quality'
import { automaticRows } from '../market-cycle/automation'
import { evaluate, type Evidence } from '../market-cycle/engine'
import { breadthChange, compareReturns, decideMarket, freshness, macroReading, nyDate, periodReturn, qualifiedBreadth, recentDirection, relativeVolume, type Breadth, type MarketGroup, type MarketSlice, type Point } from './model'
import { loadDataJson } from '../../utils/dataJson'
import { FEED_FIELDS, FILES, mergeSnapshots, rateComponents, type Feed, type Snapshots } from './snapshots'
import { withinYears } from './explain'
import HistoryChart from './HistoryChart'
import { format, MarketCard, RANGES, route, SignedChg, signed, val, type Item, type RangeId } from './cards'
import PlainSummary, { type Question } from './PlainSummary'
import RelativePerformance from '../us-market/RelativePerformance'
import WeeklyMarketBrief, { type BriefSignal } from './WeeklyMarketBrief'
import UsLiquidity from './UsLiquidity'
import AdvanceDecline from './AdvanceDecline'
import CopperCard from './CopperCard'
import StressSignalCard from './StressSignalCard'
import './us-market.css'

type View = MarketGroup | 'liquidity' | 'stress'
const GROUPS: { id: View; label: string }[] = [
  { id: 'broad', label: '大盘' }, { id: 'liquidity', label: '流动性' }, { id: 'stress', label: '压力信号' }, { id: 'size', label: '规模' }, { id: 'style', label: '风格' },
  { id: 'sector', label: '行业' }, { id: 'participants', label: '参与者' },
]
const availableSeries = (s: Snapshots, asOf: string) => {
  const p = (key: string, name: string, note?: string): Item => {
    const data = s.public?.series?.[key]
    return { id: key, name, reading: data && { ...data, note: note ?? data.note } }
  }
  const m = (key: Parameters<typeof macroReading>[1], name: string, scope?: string, source?: string): Item => {
    const indicator = INDICATORS.find(i => i.key === key)
    const read = macroReading(s.macro, key, name, indicator?.freq ?? '每日', scope)
    return { id: key, name, reading: read && { ...read, unit: key === 'hfEquityLs' || key === 'putCall' ? '倍' : read.unit, source: source ?? read.source, note: indicator?.limit ?? read.note } }
  }
  const hy = s.public?.series?.hyDaily
  const coreHy = m('hy', '美国高收益债利差')
  const hyDate = coreHy.reading?.history.at(-1)?.[0] ?? ''
  const publicHy = hy?.history.at(-1)?.[0] ?? ''
  const credit = publicHy >= hyDate ? recentDirection(hy?.history ?? [], asOf) : undefined
  // Prefer the daily public series whenever it is at least as recent as the macro snapshot.
  const daily = (key: string, fallback: Item): Item => {
    const row = s.public?.series?.[key]
    return row && (row.history.at(-1)?.[0] ?? '') >= (fallback.reading?.history.at(-1)?.[0] ?? '') ? { id: fallback.id, name: fallback.name, reading: row } : fallback
  }
  return { p, m, credit, hy: daily('hyDaily', coreHy), vix: daily('vixDaily', m('vix', 'VIX 波动率')) }
}

const selectBreadth = (s: Snapshots, slice?: MarketSlice): Breadth | undefined => {
  if (!slice) return undefined
  return s.breadth?.breadth?.[slice.id] ?? s.breadth?.breadth?.[`sector-${slice.symbol.toLowerCase()}`]
}
const sliceVolume = (s: Snapshots, slice?: MarketSlice): number | undefined =>
  slice && relativeVolume(slice.volume ?? [], slice.history, s.slices?.shortSessions)

function comparisonVolume(s: Snapshots, slice?: MarketSlice) {
  const publicRatio = s.public?.series?.volumeRatio?.history.at(-1)
  if (slice?.id === 'spx' && publicRatio && publicRatio[0] === slice.history.at(-1)?.[0]
    && Number.isFinite(publicRatio[1]) && publicRatio[1] > 0) {
    return { ratio: publicRatio[1], usesMarketVolume: true }
  }
  return { ratio: sliceVolume(s, slice), usesMarketVolume: false }
}

function MarketMatrix({ slices, active, benchmark, s, choose }: {
  slices: MarketSlice[]; active?: MarketSlice; benchmark: Point[]; s: Snapshots; choose(slice: MarketSlice): void
}) {
  if (!slices.length) return null
  return <section className="us-market__matrix ui-table-wrap" aria-label="同类市场比较" tabIndex={0}>
    <table>
      <caption>同类市场比较</caption>
      <thead><tr><th scope="col">市场</th><th scope="col">5 日</th><th scope="col">20 日</th><th scope="col">20 日相对标普</th><th scope="col">高于 200 日线</th><th scope="col">前瞻 P/E</th><th scope="col">成交量比</th><th scope="col">行情日期</th></tr></thead>
      <tbody>{slices.map(slice => {
        const breadth = selectBreadth(s, slice)
        const date = slice.history.at(-1)?.[0]
        const { ratio, usesMarketVolume } = comparisonVolume(s, slice)
        return <tr key={slice.id} className={active?.id === slice.id ? 'is-active' : ''}>
          <th scope="row"><button type="button" aria-pressed={active?.id === slice.id} onClick={() => choose(slice)}>{slice.name}<small>{slice.symbol}</small></button></th>
          <td><SignedChg value={periodReturn(slice.history, 5)} unit="%" /></td>
          <td><SignedChg value={periodReturn(slice.history, 20)} unit="%" /></td>
          <td><SignedChg value={compareReturns(slice.history, benchmark, 20)} unit=" 个百分点" /></td>
          <td>{qualifiedBreadth(breadth) && breadth.date === date ? format(breadth.above200, '%') : '—'}</td>
          <td>{slice.valuation ? <span title={`${slice.valuation.date} · ${slice.valuation.scope ?? slice.scope}`}>{format(slice.valuation.value, '倍')}</span> : '—'}</td>
          <td>{ratio === undefined ? '—' : <>
            {ratio.toFixed(2)} 倍{' '}
            {slice.id === 'spx' && <small className="us-market__volume-scope">{usesMarketVolume ? '全美市场' : '标的自身'}</small>}
          </>}</td>
          <td>{date ?? '—'}</td>
        </tr>
      })}</tbody>
    </table>
  </section>
}

function evaluateStance(s: Snapshots, asOf: string, slice: MarketSlice | undefined, set: ReturnType<typeof availableSeries>) {
  const breadth = selectBreadth(s, slice)
  const date = slice?.history.at(-1)?.[0]
  const change = Math.abs(Date.parse(breadth?.date ?? '') - Date.parse(date ?? '')) <= 3 * 86_400_000 ? breadthChange(breadth, asOf) : undefined
  const daily = periodReturn(slice?.history ?? [], 1)
  const { ratio, usesMarketVolume } = comparisonVolume(s, slice)
  const volumeConfirmed = date && freshness(date, '每日', asOf) === '近期观测' && daily !== undefined && ratio !== undefined
    ? daily > 0 && ratio >= 1 : undefined
  return {
    breadth, volumeConfirmed, change, usesMarketVolume,
    result: decideMarket({ breadth: change?.direction, volumeConfirmed, credit: set.credit }),
  }
}

function CycleReference({ s, id, asOf }: { s: Snapshots; id: string | undefined; asOf: string }) {
  const market = id === 'spx' || id === 'ndx' ? id : undefined
  const cycle = market && s.cycle?.markets?.[market]
  const result = market && cycle ? evaluate(market, cycle, {}, null, s.macro ?? null, asOf, automaticRows(market, s.auto ?? null, null, asOf)) : null
  const stage = s.macro && stageFromSnapshot(s.macro)
  const stale = s.macro && checkQuality(s.macro, null, new Date(asOf)).stageAffected
  const expl = (r: Evidence) => r.available ? r.detail : r.pendingReason ?? r.detail
  return <details className="us-market__reference">
    <summary>宏观阶段与牛熊周期参考</summary>
    <p>风险预算阶段 <strong>{stage ? stage.stage?.name ?? '信号待补全' : '暂无读数'}</strong>{stale && stale.length > 0 ? ' · 部分阶段输入缺失或过期' : ''} · <Link to={route('us')}>美国宏观</Link></p>
    {result && <><p>牛熊周期自动读数 <strong>{result.summary.state}</strong> · 有效证据 {result.summary.valid}/6 · <Link to={route(`market-cycle&market=${market}`)}>牛熊周期与回测</Link></p>
      <ul>{result.rows.map(r => <li key={r.id}><strong>{r.name}</strong> {expl(r)}</li>)}</ul></>}
    <p>用于观察风险与修复。20 周线回测应同时看回报和回撤。</p>
  </details>
}

export default function UsMarketView() {
  const [params, setParams] = useSearchParams()
  const group = GROUPS.find(g => g.id === params.get('view'))?.id ?? 'broad'
  const stressOnly = group === 'stress'
  const [snap, setSnap] = useState<Snapshots>({})
  const [failed, setFailed] = useState<Feed[]>([])
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    if (stressOnly) return
    const abort = new AbortController()
    const feeds = Object.entries(FILES) as [Feed, string][]
    Promise.allSettled(feeds.map(async ([key, file]) => {
      // 与宏观攻守、大师读数共享请求与会话缓存；点「刷新快照」（attempt>0）时跳过会话缓存重新确认
      const data = await loadDataJson<Record<string, unknown> | null>(file, { signal: abort.signal, fresh: attempt > 0 })
      const field = data?.[FEED_FIELDS[key]]
      if (key === 'slices' || key === 'auto' ? !Array.isArray(field) || field.length === 0 : !field || Array.isArray(field) || typeof field !== 'object' || Object.keys(field).length === 0) throw new Error(file)
      return [key, data] as const
    })).then(results => {
      if (abort.signal.aborted) return
      setSnap(previous => mergeSnapshots(previous, Object.fromEntries(results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []))))
      setFailed(feeds.filter((_, i) => results[i].status === 'rejected').map(([key]) => key))
      setLoading(false)
    })
    return () => abort.abort()
  }, [attempt, stressOnly])

  const all = snap.slices?.slices ?? []
  const spx = all.find(s => s.id === 'spx')
  const slices = all.filter(s => s.group === group || (group === 'size' && s.id === 'spx'))
  const slice = slices.find(s => s.id === params.get('index')) ?? slices[0]
  const go = (view: View, index?: string) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (view === 'broad') next.delete('view')
    else next.set('view', view)
    if (index) next.set('index', index)
    else next.delete('index')
    return next
  }, { replace: true })
  const range: RangeId = RANGES.find(r => r.id === params.get('range'))?.id ?? '5y'
  const years = RANGES.find(r => r.id === range)?.years ?? null
  const setRange = (id: RangeId) => setParams(prev => {
    const next = new URLSearchParams(prev)
    if (id === '5y') next.delete('range')
    else next.set('range', id)
    return next
  }, { replace: true })
  const asOf = nyDate()
  const rangeSelector = <div className="us-market__range" title="图表与区间均值随所选区间变化">
      <Segmented label="历史区间" items={RANGES.map(({ id, label }) => ({ id, label }))} value={range} onChange={setRange} />
      <span className="visually-hidden">图表与区间均值随所选区间变化</span>
    </div>
  const indexSelector = group === 'broad' && slice
    ? <Segmented label="美股指数" items={slices.map(item => ({ id: item.id, label: item.name }))} value={slice.id} onChange={id => go(group, id)} />
    : group !== 'liquidity' && group !== 'participants' && slice
      ? <label className="us-market__select">比较标的
        <select value={slice.id} onChange={event => go(group, event.target.value)}>{slices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      </label>
      : null
  /** 指数靠左、区间靠右；流动性/参与者无指数选择时区间仍控制卡片均值 */
  const chartBar = <div className="us-market__chart-bar">
    {indexSelector}
    {rangeSelector}
  </div>
  const controls = <>
    <div className="us-market__top">
      <Segmented label="美股细分" items={GROUPS} value={group} onChange={next => go(next)} />
      {!stressOnly && <div className="us-market__top-end">
        <p className="us-market__legend">美股绿涨红跌</p>
        <button type="button" className="tool-btn" disabled={loading} onClick={() => { setLoading(true); setAttempt(n => n + 1) }}><RefreshCw size={15} aria-hidden="true" />刷新快照</button>
      </div>}
    </div>
    {!stressOnly && <p className="us-market__notice" role="status">{loading ? '正在核对数据快照…' : failed.length ? `部分数据暂时不可用（${failed.length} 个快照），保留可用读数。` : ''}</p>}
  </>
  if (stressOnly) return <section className="us-market" aria-label="美股市场仪表盘">
    {controls}
    <StressSignalCard />
    <Link to="/invest/dashboard">返回投资决策仪表盘</Link>
  </section>
  if (group === 'liquidity') return <section className="us-market" aria-label="美股市场仪表盘">
    {controls}{chartBar}<UsLiquidity series={snap.public?.series} asOf={asOf} years={years} />
  </section>
  const sets = availableSeries(snap, asOf)
  const { p, m } = sets
  const factSet = snap.public?.series?.spxFactSetFpe
  const dailyYield = snap.public?.series?.tenYearDaily
  const dailyRates = new Map(dailyYield?.history ?? [])
  const yieldSpread = factSet?.history.flatMap(([date, pe]): Point[] => {
    const yieldAtDate = dailyRates.get(date)
    return pe > 0 && yieldAtDate !== undefined ? [[date, 100 / pe - yieldAtDate]] : []
  })
  const spreadItem: Item = {
    id: 'spread', name: '标普预期盈利收益率减国债',
    reading: yieldSpread?.length && factSet ? val('股债息差', ' 个百分点', factSet.source, 'FactSet 标普 500／FRED 10 年期美债', '每周', yieldSpread, '同日 100 ÷ 未来 12 个月市盈率 − 10 年期美债收益率。') : undefined,
  }
  const sectorValuation = slice?.group === 'sector' ? { ...p(`${slice.symbol.toLowerCase()}FactSetFpe`, 'FactSet 行业预期市盈率'), id: 'sectorFpe' } : undefined
  const stance = evaluateStance(snap, asOf, slice, sets)
  const marketDate = slice?.history.at(-1)?.[0]
  const facts = (snap.auto?.facts ?? []).filter(f => f.market === slice?.id)
  const fact = (key: string, name: string): Item => {
    const data = facts.filter(f => f.metricId === key && f.kind === 'observed').sort((a, b) => a.observationDate.localeCompare(b.observationDate))
    const last = data.at(-1)
    return { id: `fact-${key}`, name, reading: last && { ...val(name, last.unit, last.source, slice?.name ?? '指数', '每周', data.map(f => [f.observationDate, f.value]), last.description), releasedAt: last.availableAt ?? undefined } }
  }
  const aggregate = slice && snap.indexes?.indexes?.[slice.id]?.agg
  const aggregateItem: Item = { id: 'aggregateFpe', name: '成分股汇总预期市盈率', reading: aggregate && val('成分股汇总预期市盈率', '倍', '', slice.name, '每日', [[aggregate.date, aggregate.fwd]], `估值覆盖 ${aggregate.fwdCount}/${aggregate.total}，详见估值位置。`) }
  const fundMetric = (metric: MarketSlice['valuation'] | undefined, name: string, unit: string, id: string): Item => ({
    id, name, reading: metric?.source && slice ? val(name, unit, metric.source, metric.scope ?? slice.scope, '每日', metric.history?.length ? metric.history : [[metric.date, metric.value]]) : undefined,
  })
  const fundValuations = slice?.valuation?.source ? [
    fundMetric(slice.valuation, 'ETF 发行商预期市盈率', '倍', 'fundFpe'),
    fundMetric(slice.earnings, '未来 3–5 年预计盈利增长', '%', 'fundGrowth'),
    { name: '盈利预期上调／下调' },
  ] : aggregate ? [aggregateItem, fact('fwd_pe', '预期市盈率'), fact('fwd_pe_5y_percentile', '预期市盈率近 5 年分位')] : [{ name: '预期市盈率' }, { name: '盈利预期上调／下调' }]
  const breadthItem = (row: Breadth | undefined, name: string): Item => {
    if (!qualifiedBreadth(row)) return { id: 'breadth200', name }
    const backfilled = (row.backfill?.length ?? 0) > (row.history?.length ?? 0)
    const history = backfilled ? row.backfill! : row.history?.length ? row.history : [[row.date, row.above200] as Point]
    const change = row === stance.breadth ? stance.change : undefined
    return {
      id: 'breadth200', name,
      reading: val(name, '%', row.source, backfilled && row.backfillScope ? `${row.scope}；走势${row.backfillScope}` : row.scope, '每日', history,
        `覆盖 ${row.covered}/${row.total}。${change ? ` 相对 ${change.date} ${signed(change.delta, ' 个百分点')}（${change.scope}）。` : ''}`),
    }
  }
  const breadthPct = breadthItem(stance.breadth, '高于 200 日线的成分股')
  const retailCash = p('retailCash', '散户现金')
  const retailStocks = p('retailStocks', '散户股票仓位')
  const retailBull = p('retailBull', 'AAII 散户看多')
  const retailBear = p('retailBear', 'AAII 散户看空')
  const managerCash = p('managerCash', 'BofA 全球基金经理现金')
  const liquidAssets = p('fundLiquidity', '股票共同基金流动资产比率')
  const fundFlows = p('domesticFlows', '美国股票基金与 ETF 周净流量')
  const managerUs = p('managerUsOverweight', 'BofA 受访经理美股净超配')
  const moneyFunds = [p('mmfTotal', '美国货币基金总资产'), p('mmfRetail', '零售货币基金资产'), p('mmfInstitutional', '机构货币基金资产')]
  const hedge = [
    m('hfEquityLs', 'OFR 对冲基金股票多空比', '合格对冲基金 · 美国与境外股票', 'https://www.financialresearch.gov/hedge-fund-monitor/datasets/fpf/'),
    p('primeEquityLs', '高盛美国多空基金样本'), p('primeTechLs', '高盛美国科技多空样本'),
    p('primeGross', '高盛美国样本总敞口／净值'), p('primeNet', '高盛美国样本净多敞口／净值'),
    ...(snap.public?.series?.ofrEquityGross ? [p('ofrEquityGross', 'OFR 股票总名义敞口'), p('ofrCashEquityLs', 'OFR 股票现货多空比')] : []),
  ]
  const broker = [
    p('finraDebt', 'FINRA 券商融资余额'),
    p('finraDebtYoy', 'FINRA 融资余额同比'), m('marginGdp', '保证金债务／GDP', 'FINRA 会员券商客户'),
    snap.public?.series?.finraCashDebt ? p('finraCashDebt', '券商客户现金／融资') : m('cashDebt', '券商客户现金／融资', 'FINRA 会员券商客户'),
  ]
  const futures = [
    p('cftcSpxLev', '标普期货 · 杠杆基金'), p('cftcNdxLev', '纳指期货 · 杠杆基金'),
    p('cftcSpxAsset', '标普期货 · 资产管理机构'), p('cftcNdxAsset', '纳指期货 · 资产管理机构'),
  ]
  // Display-only rate components; deliberately not added to any PlainSummary question.
  const rateItems: Item[] = Object.entries(rateComponents(snap.rates)).map(([id, reading]) => ({ id, name: reading.name, reading }))
  const tenYearItem: Item = dailyYield ? { ...p('tenYearDaily', '美国 10 年期国债'), id: 'tenYear' } : m('tenYear', '美国 10 年期国债')
  const marketBreadth = breadthItem(snap.breadth?.breadth?.spx, '标普 500 高于 200 日线的成分股')
  const highsItem = (row: Breadth | undefined, name: string): Item => {
    const hl = row?.highsLows
    if (!row || !hl || !row.netHighs?.length) return { id: 'netHighs', name }
    return {
      id: 'netHighs', name,
      reading: val(name, ' 个百分点', row.source, `${row.scope}；按收盘价计，走势${row.backfillScope ?? '按当前成分名单回算'}`, '每日', row.netHighs,
        `${hl.date}：创 52 周新高 ${hl.newHighs} 只，新低 ${hl.newLows} 只；当天上涨 ${hl.advancers} 只、下跌 ${hl.decliners} 只（共 ${hl.covered} 只）。`),
    }
  }
  const marketHighs = highsItem(snap.breadth?.breadth?.spx, '标普 500 净新高比例')
  const fearGreed = p('fearGreed', 'CNN 恐惧与贪婪指数')
  const cnnParts = [
    p('cnnMomentum', '指数动量'), p('cnnStrength', '52 周新高 vs 新低'), p('cnnBreadth', '上涨 vs 下跌成交量'), p('cnnPutCall', '看跌／看涨期权'),
    p('cnnVolatility', '波动率'), p('cnnSafeHaven', '避险需求（股 vs 债）'), p('cnnJunkBond', '垃圾债需求'),
  ]
  const cape = p('shillerCape', '席勒市盈率 CAPE（1900 年起）')
  const trailingPe = p('spxPe', '过去 12 个月市盈率（1900 年起）')
  const dividendYield = p('spxDividendYield', '标普 500 股息率')
  const skew = p('skew', 'SKEW 尾部风险指数')
  const baaAaa = p('baaAaa', '穆迪 Baa − Aaa 公司债利差（1919 年起）')
  const naaim = p('naaim', 'NAAIM 主动经理仓位')
  const marketStance = evaluateStance(snap, asOf, spx, sets).result.label
  const questions: Question[] = [
    { title: '股市贵不贵？', items: [cape, p('spxFactSetFpe', '标普预期市盈率'), spreadItem, trailingPe, dividendYield], offense: '估值不贵', defense: '估值偏贵', neutral: '估值适中' },
    { title: '大家的情绪如何？', items: [fearGreed, sets.vix, m('putCall', '期权 Put/Call'), retailBull, retailBear], offense: '偏悲观（逆向看是机会）', defense: '偏乐观（要防回调）', neutral: '情绪中性' },
    { title: '交易量和参与度？', items: [marketBreadth, marketHighs, p('volumeRatio', '全美 20 日量比')], offense: '参与广、量能足', defense: '参与度偏弱', neutral: '量能一般' },
    { title: '场外子弹多不多？', items: [retailCash, managerCash, liquidAssets, p('finraCashDebt', '券商客户现金／融资')], offense: '子弹充足', defense: '子弹不足', neutral: '子弹一般' },
    { title: '杠杆和仓位高不高？', items: [p('finraDebtYoy', '融资余额同比'), m('marginGdp', '融资／GDP'), m('hfEquityLs', 'OFR 对冲基金多空比'), p('cftcSpxLev', '标普期货杠杆基金'), naaim], offense: '仓位偏轻、有回补空间', defense: '杠杆偏高、仓位拥挤', neutral: '高低互见（看下方各项）' },
    { title: '盈利、利率和信用环境？', items: [p('spxForwardEpsChange', '未来12个月 EPS 预期较季末变化'), p('spxEarningsNextYear', '明年盈利增速预测'), sets.hy, baaAaa, tenYearItem, m('nfci', '金融条件指数')], offense: '环境友好', defense: '环境偏紧', neutral: '环境中性' },
  ]
  const weeklySignals: BriefSignal[] = [
    { item: marketBreadth, label: '标普 500 高于 200 日线的成分股', polarity: 1, min: 1 },
    { item: marketHighs, label: '标普 500 净新高比例', polarity: 1, min: 1 },
    { item: sets.vix, label: 'VIX 波动率', polarity: -1, min: 1 },
    { item: sets.hy, label: '美国高收益债利差', polarity: -1, min: sets.hy.reading?.unit === 'bp' ? 5 : 0.05 },
  ]
  const trendLean = marketStance === '防守压力上升' ? 'defense' as const : marketStance === '修复证据增强' ? 'offense' as const : 'neutral' as const
  const cash = [retailCash, managerCash, liquidAssets, retailStocks, ...moneyFunds, fundFlows, managerUs]
  const positions = [hedge[0], broker[0], futures[0], naaim, ...hedge.slice(1), ...broker.slice(1), ...futures.slice(1)]
  const title = group === 'participants' ? '投资者仓位与资金' : slice?.name || '美股市场'
  const relative = compareReturns(slice?.history ?? [], spx?.history ?? [], 20)
  const volumeDate = slice?.volume?.at(-1)?.[0]
  const volumeRatio = sliceVolume(snap, slice)
  const ownRatio: Item = { id: 'ownVolume', name: '所选标的 20 日量比', reading: slice && volumeDate && volumeRatio !== undefined ? val('量比', '倍', slice.source, slice.scope, '每日', [[volumeDate, volumeRatio]], '当日成交量 ÷ 前 20 个交易日均量。') : undefined }
  const freshnessText = marketDate ? `收盘 ${marketDate} · ${freshness(marketDate, '每日', asOf)}` : '收盘日期待确认'
  const matrix = <MarketMatrix slices={slices} active={slice} benchmark={spx?.history ?? []} s={snap} choose={item => go(group, item.id)} />
  return <section className="us-market" aria-label="美股市场仪表盘">
    {controls}
    <WeeklyMarketBrief market="us" asOf={asOf} benchmark={spx} peers={all} signals={weeklySignals} loading={loading} />
    <details className="weekly-brief__full">
      <summary>市场各维度依据</summary>
      <PlainSummary asOf={asOf} questions={questions} trend={marketStance === '证据不足' ? undefined : { label: marketStance, lean: trendLean }} />
    </details>
    <header className="us-market__hero">
      {chartBar}
      <div>
        <p className="us-market__muted">{group === 'participants' ? '美国市场及相关全球样本' : `${slice?.scope ?? '美国股票市场'} · ${freshnessText}`}</p>
        <h2>{title}</h2>
        {group === 'broad' && slice && slice.history.length > 0 && <p className="us-market__return">
          {format(slice.history.at(-1)![1], ' 点')} <span>指数收盘</span>
          {slice.source?.startsWith('https://') && <a className="us-market__link" href={slice.source} target="_blank" rel="noreferrer">行情来源</a>}
        </p>}
        {group !== 'participants' && <p className="us-market__return" title={slice?.priceNote}><SignedChg value={periodReturn(slice?.history ?? [], 5)} unit="%" /> <span>近 5 日</span>{slice?.id !== 'spx' && <span>近 20 日相对标普 <SignedChg value={relative} unit=" 个百分点" /></span>}</p>}
        {group !== 'participants' && slice && <HistoryChart points={withinYears(slice.history, years)} label={`${slice.name}价格走势`} format={value => format(Math.round(value * 100) / 100, '')} priceRange={range} />}
      </div>
      {group !== 'participants' && <div className="us-market__stance" data-state={stance.result.label}>
        <p className="us-market__muted">判断对象：{slice?.name ?? '所选指数'}</p>
        <strong>{stance.result.label}</strong><p>{stance.result.detail}</p>
        <dl>
          <div><dt>成分股宽度</dt><dd title={stance.change?.scope}>{stance.change ? signed(stance.change.delta, ' 个百分点') : '待确认'}</dd></div>
          <div><dt>{stance.usesMarketVolume ? '全美量能／所选指数涨跌' : '上涨日量能'}</dt><dd>{stance.volumeConfirmed === undefined ? '待确认' : stance.volumeConfirmed ? '放量上涨' : '未见放量上涨'}</dd></div>
          <div><dt>美国信用利差</dt><dd>{sets.credit === 'worsening' ? '走阔' : sets.credit === 'improving' ? '收窄' : sets.credit === 'steady' ? '持平' : '待确认'}</dd></div>
        </dl>
        <p className="us-market__stance-help">这是看“最近一周”的趋势判断：上涨的股票是否变多、上涨时有没有放量、垃圾债利差是否收窄。三者都改善才算“修复证据增强”；股票变少且利差走阔则是“防守压力上升”。</p>
      </div>}
    </header>
    <RelativePerformance market="us" slices={all} asOf={asOf} />
    {group !== 'participants' && (
      <AdvanceDecline
        key={slice?.id === 'ndx' ? 'ndx' : 'spx'}
        initialUniverse={slice?.id === 'ndx' ? 'ndx' : 'spx'}
        asOf={asOf}
        breadth={{ spx: snap.breadth?.breadth?.spx, ndx: snap.breadth?.breadth?.ndx }}
        indexes={{
          spx: snap.slices?.slices?.find(s => s.id === 'spx')?.history ?? spx?.history,
          ndx: snap.slices?.slices?.find(s => s.id === 'ndx')?.history,
        }}
      />
    )}
    {group !== 'participants' && <StressSignalCard />}
    <div className="us-market__grid">
      {group !== 'participants' && <>
        <MarketCard title="估值与盈利" items={[
          ...(slice?.id === 'spx' ? [
            cape, p('spxFactSetFpe', 'FactSet 标普预期市盈率'), spreadItem, trailingPe, dividendYield, p('spxEarningsNow', '标普最新季度盈利增长'),
            p('spxTrailingFpe', 'FactSet 标普过去 12 个月市盈率'), p('spxForwardEpsChange', '未来12个月 EPS 预期较季末变化'),
            p('spxEarningsNextQuarter', '标普下季度盈利增速预测'), p('spxEarningsThisYear', '标普本年度盈利增速预测'), p('spxEarningsNextYear', '标普下一年度盈利增速预测'),
          ] : []),
          ...(sectorValuation?.reading ? [sectorValuation] : []),
          ...fundValuations,
        ]} asOf={asOf} years={years} link={{ to: '/invest/index-valuation', label: '查看估值位置' }} />
        <MarketCard title="宽度与成交" items={[
          breadthPct,
          ...(slice ? [highsItem(stance.breadth, '净新高比例（52 周新高 − 新低）')] : []),
          { id: 'breadth50', name: '高于 50 日线的成分股', reading: qualifiedBreadth(stance.breadth) && stance.breadth.above50 !== undefined ? val('成分宽度', '%', stance.breadth.source, stance.breadth.scope, '每日', [[stance.breadth.date, stance.breadth.above50]]) : undefined },
          ...(slice?.id === 'spx' ? [p('volumeRatio', '全美股票 20 日量比'), p('volume', '全美股票日成交量')] : [ownRatio, p('volumeRatio', '全美股票 20 日量比'), p('volume', '全美股票日成交量')]),
        ]} asOf={asOf} years={years} />
        <MarketCard title="市场情绪" items={[fearGreed, sets.vix, m('putCall', 'Cboe 期权 Put/Call', 'Cboe 全产品'), retailBull, retailBear, skew, ...cnnParts]} asOf={asOf} years={years} />
        <MarketCard title="仓位与杠杆" items={positions} asOf={asOf} years={years} />
        <MarketCard title="现金与流向" items={cash} asOf={asOf} years={years} />
        <MarketCard title="信用与利率" items={[sets.hy, baaAaa, tenYearItem, ...rateItems, m('nfci', '芝加哥联储金融条件指数')]} asOf={asOf} years={years} link={{ to: '/invest/index-valuation?tab=spread&mkt=us', label: '查看美股股债息差' }} />
      </>}
      {group === 'participants' && <>
        <MarketCard title="美国散户" items={[retailCash, retailStocks, retailBull, retailBear]} asOf={asOf} years={years} />
        <MarketCard title="基金经理与申赎" items={[managerCash, naaim, liquidAssets, fundFlows, managerUs]} asOf={asOf} years={years} />
        <MarketCard title="对冲基金仓位" items={hedge} asOf={asOf} years={years} />
        <MarketCard title="券商融资" items={broker} asOf={asOf} years={years} />
        <MarketCard title="股指期货仓位" items={futures} asOf={asOf} years={years} />
        <MarketCard title="货币基金资产" items={moneyFunds} asOf={asOf} years={years} />
      </>}
    </div>
    {group !== 'participants' && <CopperCard series={snap.public?.series} asOf={asOf} />}
    {matrix}
    <CycleReference s={snap} id={slice?.id} asOf={asOf} />
    <details className="us-market__reference"><summary><CircleHelp size={16} aria-hidden="true" />如何读图</summary>
      <p>价格与成交以完成的交易日为准。ETF 在表内注明代理范围。宽度按成分股计算，覆盖低于 95% 时暂停使用。相对收益比较同日数据。</p>
      <p>信用利差和宽度方向使用约一周前的观测。月度与季度资金数据按公布频率展示，失去时效或缺少数据时仍可查阅历史。</p>
    </details>
  </section>
}
