import React, { useCallback, useEffect, useState } from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { LoadError, Page } from '../components/ui'
import { PageTitle } from '../components/ui/PageTabs'
import { fetchIndexQuotes } from '../services/indexQuotes'
import { RiskSummary } from '../features/macro/RiskSummary'
import { riskAssessment } from '../features/macro/riskStage'
import { useMacroSnapshot } from '../features/macro/useMacroSnapshot'
import { loadDailyAnalysis, loadDailySnapshots } from '../features/daily-analysis/data'
import type { DailySnapshot } from '../features/daily-analysis/types'
import RiskBudgetBlock from '../features/risk-budget/RiskBudgetBlock'
import { MARKET_GROUPS, breadthIsPartial, metricsWithBreadth, moodOf, readQuoteCache, writeQuoteCache, type QuoteCache, type QuoteRow } from '../features/watch/sentiment'
import { hold } from '../utils/hold'
import '../styles/watch.css'

const fmt = (n: number, digits = 2): string => n.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
const signed = (n: number): string => `${n > 0 ? '+' : ''}${fmt(n)}%`
const toneClass = (change: number, redUp: boolean): string => change === 0 ? 'is-flat' : (change > 0) === redUp ? 'is-red' : 'is-green'

function BlockHead({ title, note, to, link }: { title: string; note?: string; to: string; link: string }): JSX.Element {
  return (
    <header className="watch-block__head">
      <div><h2>{title}</h2>{note && <p>{note}</p>}</div>
      <Link to={to} className="watch-more">{link}<ArrowRight size={14} aria-hidden="true" /></Link>
    </header>
  )
}

interface SentimentData { equityPC: number | null; spxPC: number | null; pcDate?: string; vix: number | null; vix3m: number | null; vixDate?: string; gexBn: number | null; goldSilver: number | null }
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

/** 期权情绪摘要：与投资计划「情绪」页签同一个 /api/sentiment；单独标记错误 */
function OptionSentiment({ tick }: { tick: number }): JSX.Element | null {
  const [d, setD] = useState<SentimentData | null>()
  useEffect(() => {
    let alive = true
    setD(undefined)
    fetch(`${API_BASE}/api/sentiment`, { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() })
      .then((x: SentimentData) => { if (alive) setD(x) })
      .catch(() => { if (alive) setD(null) })
    return () => { alive = false }
  }, [tick])
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  if (d === undefined) return <p className="watch-muted">正在读取期权情绪…</p>
  if (!d) return <p className="watch-muted">期权情绪暂无可用数据</p>
  const items: Array<[string, string]> = []
  if (num(d.equityPC)) items.push(['个股 P/C', fmt(d.equityPC)])
  if (num(d.spxPC)) items.push(['SPX P/C', fmt(d.spxPC)])
  if (num(d.vix) && num(d.vix3m)) items.push(['VIX 期限', d.vix > d.vix3m ? '倒挂' : d.vix >= d.vix3m * 0.9 ? '接近倒挂' : '正常'])
  if (num(d.gexBn)) items.push(['Net GEX', `${fmt(d.gexBn, 1)} 十亿`])
  if (num(d.goldSilver)) items.push(['金银比', fmt(d.goldSilver, 1)])
  if (!items.length) return <p className="watch-muted">暂无可用读数</p>
  return (
    <div className="watch-optsent">
      <h3>期权情绪{d.pcDate ? <small>P/C {d.pcDate.slice(5)}</small> : null}</h3>
      <dl className="watch-readings">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <p className="watch-muted"><Link to="/investment-plan-2026?tab=sentiment">情绪解读 →</Link></p>
    </div>
  )
}

type GroupState = { rows: QuoteRow[]; source: 'live' | 'cache' | 'daily'; at?: string }

/** 开盘前行情源会把涨跌清零，这时的 0.00% 不是「没涨没跌」 */
const notOpen = (id: string, state: GroupState, q: QuoteRow): boolean =>
  id !== 'us' && state.source === 'live' && q.changePercent === 0 && !!q.quoteTime && q.quoteTime.slice(-5) < '09:30'
const change = (id: string, state: GroupState, q: QuoteRow): string => notOpen(id, state, q) ? '还没开盘' : signed(q.changePercent)

function QuoteDate({ state, quote }: { state: GroupState; quote: QuoteRow }) {
  if (state.source !== 'live') return <small className="watch-delayed">
    {state.source === 'daily' ? '复盘快照' : '缓存'} {quote.quoteTime?.slice(5) ?? state.at}
  </small>
  return <small>{quote.quoteTime ? '行情 ' + quote.quoteTime.slice(5) : '行情时间未提供'}</small>
}

function Breadth({ data }: { data: DailySnapshot }) {
  const { upCount: up, downCount: down } = metricsWithBreadth(data)
  if (up === null || down === null || up + down <= 0) return <p className="watch-muted">涨跌家数暂缺</p>
  const share = 100 * up / (up + down)
  return <div className="watch-breadth" aria-label={`上涨 ${up} 家，下跌 ${down} 家`}>
    <div className="watch-breadth__text">
      <b>A 股上涨占比 {fmt(share, 0)}%</b><span>{data.dataDate} · {data.session === 'intraday' ? '盘中' : '复盘'}</span>
    </div>
    <svg className="watch-breadth__bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
      <rect className="watch-breadth__down" width="100" height="8" />
      <rect className="watch-breadth__up" width={share} height="8" />
    </svg>
    <div className="watch-breadth__text">
      <span className="is-red">上涨 {up}</span><span>{breadthIsPartial(data) ? '沪深两市，不含平盘' : '不含平盘'}</span><span className="is-green">下跌 {down}</span>
    </div>
  </div>
}

function MarketsBlock({ groups, loading, data }: {
  groups: Record<string, GroupState>; loading: boolean; data?: DailySnapshot
}) {
  const markets = (['cn', 'hk', 'us'] as const).map(id => {
    const group = MARKET_GROUPS.find(g => g.id === id)!
    const state = groups[id]
    const rows = state?.rows ?? []
    const lead = rows.find(item => item.symbol === 'sh000300' || item.name === '沪深300')
      ?? rows.find(item => item.symbol === group.items[0].symbol) ?? rows[0]
    return { ...group, state, lead, others: rows.filter(item => item !== lead) }
  })
  // 只比较本次取得、有报价时间的指数。缓存与复盘快照单列，避免混合比较。
  const priced = markets.flatMap(m => m.state?.source === 'live' ? m.state.rows.filter(q => q.quoteTime) : [])
  const mover = priced.length > 1 && !loading
    ? priced.sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))[0] : null
  return (
    <section className={loading ? 'watch-block watch-markets hold-height' : 'watch-block watch-markets'} style={hold(327, 396)} aria-label="全球市场">
      <BlockHead title="三地指数" note="A 股、港股红涨绿跌 · 美股绿涨红跌" to="/pulse" link="热力图与走势" />
      <div className="watch-quotes">
        {markets.map(({ id, title, redUp, lead, state }) => <div key={id}>
          <b>{lead?.name ?? title}</b>
          {lead ? <>
            <strong className={`watch-q__chg ${toneClass(lead.changePercent, redUp)}`}>{change(id, state, lead)}</strong>
            <span>{fmt(lead.price)}</span>
            <QuoteDate state={state} quote={lead} />
          </> : <p className="watch-muted">{loading ? '加载中…' : '暂未取得'}</p>}
        </div>)}
      </div>
      {mover && mover.changePercent !== 0 && <p className="watch-mover">
        <b>涨跌幅最大</b>{mover.name} {signed(mover.changePercent)}
        <small>{priced.length} 个指数中 · {mover.quoteTime?.slice(5)}</small>
      </p>}
      {data && <Breadth data={data} />}
      {markets.some(m => m.others.length) && <Details foldId="others" className="watch-others">
        <summary>更多指数</summary>
        {markets.flatMap(({ id, others, redUp, state }) => others.map(q => (
          <div className="watch-quote-row" key={q.symbol || q.name}>
            <span>{q.name}<QuoteDate state={state} quote={q} /></span>
            <span>{fmt(q.price)}</span>
            <b className={`watch-q__chg ${toneClass(q.changePercent, redUp)}`}>{change(id, state, q)}</b>
          </div>
        )))}
      </Details>}
    </section>
  )
}

function AShareBlock({ data, loading, error, onRetry }: {
  data: DailySnapshot | undefined
  loading: boolean
  error: string | null
  onRetry: () => void
}): JSX.Element {
  if (!data) {
    return (
      <section className={loading ? 'watch-block hold-height' : 'watch-block'} style={hold(790, 547)} aria-label="A股情绪">
        <BlockHead title="A股情绪" to="/daily-analysis" link="每日复盘" />
        {loading
          ? <p className="watch-muted" role="status">正在获取 A 股复盘…</p>
          : <LoadError reason={error ?? '复盘暂时取不到'} onRetry={onRetry} />}
      </section>
    )
  }
  const m = metricsWithBreadth(data)
  const { mood, reason } = moodOf(m)
  const stats: Array<[string, string]> = [
    ['涨停', m.ztCount === null ? '—' : `${m.ztCount}`],
    ['跌停', m.dtCount === null ? '—' : `${m.dtCount}`],
    ['封板率', m.ztSealRate === null ? '—' : `${fmt(m.ztSealRate, 0)}%`],
    ['连板', m.lbCount === null ? '—' : `${m.lbCount} 家`],
    ['最高板', m.maxBoard === null ? '—' : `${m.maxBoard} 板`],
    ['成交额', m.volume === null ? '—' : `${fmt(m.volume / 10000, 2)} 万亿`],
  ]
  return (
    <section className="watch-block watch-ashare" aria-label="A股情绪">
      <BlockHead title="A股情绪" note={`交易日 ${data.dataDate}${data.session === 'intraday' ? ' · 盘中' : ''}`} to="/daily-analysis" link="每日复盘" />
      <p className={`watch-mood is-${mood === '偏热' ? 'hot' : mood === '偏冷' ? 'cold' : 'mid'}`}><strong>{mood}</strong><span>{reason}。只描述当天情绪，不是买卖信号。</span></p>
      {error && <p className="watch-muted">{error}</p>}
      <dl className="watch-stats">{stats.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="watch-flows">
        <div>
          <h3>资金流入板块</h3>
          {!data.flows.inflow.length && <p className="watch-muted">暂无数据</p>}
          <ol>{data.flows.inflow.slice(0, 5).map(f => <li key={f.name}><span>{f.name}</span><b className="is-red">+{fmt(f.amount, 1)} 亿</b></li>)}</ol>
        </div>
        <div>
          <h3>资金流出板块</h3>
          {!data.flows.outflow.length && <p className="watch-muted">暂无数据</p>}
          <ol>{data.flows.outflow.slice(0, 5).map(f => <li key={f.name}><span>{f.name}</span><b className="is-green">{fmt(f.amount, 1)} 亿</b></li>)}</ol>
        </div>
      </div>
      <p className="watch-links">
        <Link to="/sector-rotation">板块轮动 →</Link>
        <Link to="/limit-up-analysis">涨停板块 →</Link>
      </p>
    </section>
  )
}

/** 市场快览以行情为主，宏观阶段链接到共用读数的完整依据。 */
export default function WatchBoard(): JSX.Element {
  const { snap: macro, error: macroError, retry: retryMacro, refresh, live: macroLive } = useMacroSnapshot()
  const [live, setLive] = useState<Record<string, QuoteRow[]>>({})
  const [quotesLoading, setQuotesLoading] = useState(true)
  const [daily, setDaily] = useState<DailySnapshot[]>(loadDailySnapshots)
  const [dailyLoading, setDailyLoading] = useState(true)
  const [dailyError, setDailyError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState('')
  const [personalOpen, setPersonalOpen] = useState(false)
  const [sentimentOpen, setSentimentOpen] = useState(false)
  const [tick, setTick] = useState(0)

  const load = useCallback((signal: AbortSignal) => {
    setQuotesLoading(true); setDailyLoading(true); setDailyError(null)
    Promise.all(MARKET_GROUPS.map(g => fetchIndexQuotes(g.items, fetch, signal)
      .then(rows => [g.id, rows] as const)
      .catch(() => [g.id, [] as QuoteRow[]] as const)))
      .then(entries => {
        if (signal.aborted) return
        const at = new Date().toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        const fresh = Object.fromEntries(entries)
        const cache = readQuoteCache()
        for (const [id, rows] of entries) if (rows.length) cache[id] = { at, rows }
        writeQuoteCache(cache)
        setLive(fresh)
        setUpdatedAt(entries.some(([, rows]) => rows.length) ? at : '')
      })
      .finally(() => { if (!signal.aborted) setQuotesLoading(false) })
    // loadDailyAnalysis 内部对 /api/daily-analysis 使用 AbortSignal 等价的 10s 超时（L13）
    // 观察盘只用最新快照：读 daily-analysis-latest.json，不下载完整归档
    loadDailyAnalysis(signal, { archive: 'latest' })
      .then(r => {
        if (signal.aborted) return
        setDaily(r.snapshots)
        setDailyError(r.liveError
          ? (r.snapshots.length ? r.liveError : '复盘暂时取不到')
          : null)
      })
      .catch(() => {
        if (signal.aborted) return
        setDailyError('复盘暂时取不到')
      })
      .finally(() => { if (!signal.aborted) setDailyLoading(false) })
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load, tick])

  // 实时行情优先；没取到的组用上次缓存；A股再退回到复盘快照里的指数
  const groups: Record<string, GroupState> = {}
  const cache: Record<string, QuoteCache> = readQuoteCache()
  for (const g of MARKET_GROUPS) {
    if (live[g.id]?.length) groups[g.id] = { rows: live[g.id], source: 'live' }
    else if (g.id === 'cn' && daily[0]?.indices.length) groups[g.id] = { rows: daily[0].indices.map(i => ({ symbol: i.code, name: i.name, price: i.price, changePercent: i.change })), source: 'daily', at: daily[0].dataDate.slice(5) }
    else if (cache[g.id]?.rows.length) groups[g.id] = { rows: cache[g.id].rows, source: 'cache', at: cache[g.id].at }
  }
  const assessment = macro ? riskAssessment(macro) : undefined
  // 宏观还在读时先给风险那块留最上面的位置，读完不再换顺序
  const riskFirst = macro || macroError ? assessment?.valid && assessment.stage && assessment.stage.level > 0 : true
  const markets = <MarketsBlock key="markets" groups={groups} loading={quotesLoading} data={daily[0]} />
  const busy = quotesLoading || dailyLoading
  return (
    <Page className="watch-page">
      <PageTitle>市场快览</PageTitle>
      <div className="watch-toolbar">
        <div>
          <small>{busy ? '正在核对行情' : updatedAt ? '获取于 ' + updatedAt : '未获取到新行情'}</small>
        </div>
        <button type="button" className="tool-btn" disabled={busy} onClick={() => {
          setTick(n => n + 1)
          if (macro) void refresh()
          else if (macroError) retryMacro()
        }}>
          <RefreshCw size={15} aria-hidden="true" className={busy ? 'animate-spin' : undefined} />{busy ? '正在更新…' : '刷新'}
        </button>
      </div>
      <div className="watch-grid">
        <div className="watch-column">
          {!riskFirst && markets}
          {macro ? <div>
            <RiskSummary snap={macro} assessment={assessment} compact />
            {macroLive === 'fallback' && <p className="watch-muted">宏观核验失败，沿用上次可用数据。</p>}
            {macroLive === 'loading' && <p className="watch-muted" role="status">正在核验宏观读数…</p>}
          </div> : macroError
            ? <LoadError reason="宏观数据这份读数现在拿不到。" onRetry={retryMacro} />
            : <p className="watch-muted hold-height" style={hold(199, 200)} role="status">正在加载宏观数据…</p>}
          {riskFirst && markets}
        </div>
        <div className="watch-column">
          <AShareBlock data={daily[0]} loading={dailyLoading} error={dailyError} onRetry={() => setTick(n => n + 1)} />
          <Details foldId="options" className="watch-block watch-more-data" onToggle={e => setSentimentOpen(e.currentTarget.open)}>
            <summary>期权情绪</summary>
            {sentimentOpen && <OptionSentiment tick={tick} />}
          </Details>
        </div>
      </div>
      <Details foldId="personal" className="watch-block watch-more-data" onToggle={e => setPersonalOpen(e.currentTarget.open)}>
        <summary>个人风险读数 <small>压力测试、可用现金与股票占比</small></summary>
        {personalOpen && <RiskBudgetBlock macro={macro} />}
      </Details>
      <div className="watch-actions">
        <Link to="/invest/dashboard">查看决策建议 →</Link>
        <Link to="/invest/strategy">核对仓位规则 →</Link>
      </div>
    </Page>
  )
}
