import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { isWide } from '../../hooks/useWide'
import { ArrowUpRight, ChartLine, ChevronRight, ShieldCheck } from 'lucide-react'
import { useNearViewport } from '../../hooks/useNearViewport'
import { hold } from '../../utils/hold'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { localToday } from '../invest-start/checks'
import { tierLabel } from '../macro-posture/composite/timeline/dailyMath'
import { change, deltaText, headings, number, regions } from './marketMetrics'
import type { Board } from './model'
import { loadMarketBoards } from './loadMarketBoards'
import { useDeskPosture } from './posture'
import { useDeskEvidence } from './useDeskEvidence'
import { marketFocus, signalOf, toneNames, type Tone } from './decision'
import { stressPhase } from '../us-market/stressPhase'
import { describeStress } from './stress'
import { indices } from './structure'
import type { Metric } from './types'
import { DimensionDetail, MarketPulse, type DetailKey } from './DimensionDetail'
import { deskUrl, topics } from './topics'
import './homeMarket.css'

const tabName = { us: 'SPY', qqq: 'QQQ', cn: 'A股', hk: '港股' } as const
const tierTones = { offense: 'support', 'lean-offense': 'support', neutral: 'neutral', 'lean-defense': 'watch', defense: 'risk' } as const
const filters = Object.keys(toneNames) as Tone[]
const dots: Record<Tone, string> = {
  risk: 'rf-dot rf-dot--bad', watch: 'rf-dot rf-dot--warn', support: 'rf-dot rf-dot--good', neutral: 'rf-dot', unknown: 'rf-dot hm-dot--open',
}
const Dot = ({ tone }: { tone: Tone }) => <i className={dots[tone]} aria-hidden="true" />
const SHOWN = 2
type Slot = { boards?: Board[]; failed?: boolean }

/** children 放在仪表盘与仓位规则之间 */
export function HomeMarket({ children, enabled = true }: { children?: ReactNode; enabled?: boolean }) {
  const [params,setParams] = useSearchParams()
  const panel = useRef<HTMLElement>(null)
  const near = useNearViewport(panel)
  const { hash } = useLocation()
  const marketAnchor = hash.startsWith('#hm-') || hash === '#invest-mandate' || hash === '#invest-position-rules'
  const active = enabled && (near || marketAnchor || params.has('market'))
  const market = regions.find(m=>m===params.get('market')) ?? 'us'
  const [day, setDay] = useState(() => localToday())
  const [attempt, setAttempt] = useState(0)
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const posture = useDeskPosture(active, day, 0)
  const evidence = useDeskEvidence(active)
  const key = market + '|' + day
  // 换市场或换日后，之前打开的详情不再适用
  const [opened, setOpened] = useState<{ key: string; detail: DetailKey }>()
  const detail = opened?.key === key ? opened.detail : undefined
  const open = (next: DetailKey) => setOpened({ key, detail: next })
  const tabs = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const tick = () => setDay(localToday())
    window.addEventListener('focus', tick)
    const id = window.setInterval(tick, 60000)
    return () => { window.removeEventListener('focus', tick); window.clearInterval(id) }
  }, [])

  // 只在没有缓存（或重试）时请求。切换市场会中止上一次请求，旧结果不会覆盖当前。
  const have = !!slots[key]?.boards && attempt === 0
  useEffect(() => {
    if (!active || have) return
    const c = new AbortController()
    loadMarketBoards(market, day, c.signal, attempt > 0).then(boards => {
      if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { boards } }))
    }).catch(() => { if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { failed: true } })) })
    return () => c.abort()
  }, [market, day, attempt, key, have, active])

  const slot = slots[key]
  const board = slot?.boards?.[0]
  const empty = board?.readings.every(r => !r.metrics.length)
  const missing = board?.unavailable.length ?? 0
  const pick = (m: (typeof regions)[number]) => {
    const next = new URLSearchParams(params)
    if (m==='us') next.delete('market')
    else next.set('market',m)
    setParams(next,{replace:true,preventScrollReset:true})
    setAttempt(0)
  }
  const step = (e: KeyboardEvent) => {
    const at = regions.indexOf(market), end = regions.length - 1
    const to = e.key === 'ArrowRight' ? (at === end ? 0 : at + 1) : e.key === 'ArrowLeft' ? (at === 0 ? end : at - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? end : null
    if (to === null) return
    e.preventDefault()
    pick(regions[to])
    tabs.current?.querySelectorAll<HTMLElement>('[role=tab]')[to].focus()
  }
  const selected = board?.readings.find(r => r.id === detail)
  const index = board && selected ? selected.metrics.indexOf(signalOf(selected, board).metric) : -1
  const summary = posture.data?.summary
  // 压力信号与市场无关：当前市场还在读取时，沿用同一天已读到的结果，避免闪烁。
  const sameDay = Object.entries(slots).filter(([k]) => k.endsWith('|' + day)).map(([, v]) => v)
  const stressBoard = (slot?.boards ?? sameDay.find(v => v.boards)?.boards)?.[0]
  const snap = stressBoard?.stress
  const stressDone = !!stressBoard || slot?.failed
  const desc = snap ? describeStress(snap) : undefined
  const phase = snap && stressPhase(snap.latest, { stale: snap.stale })
  const stressTone: Tone = phase === 'cross' ? 'risk' : phase === 'carry' ? 'watch' : phase === 'off' && !snap?.partial ? 'neutral' : 'unknown'
  const tierTone: Tone = summary?.final && !summary.stale && !summary.partial
    ? tierTones[summary.final] : 'unknown'

  return <>
    <section ref={panel} className="hm" aria-labelledby="hm-title">
      <div className="rf-panel hm-panel">
        <header className="rf-panel__bar hm-head">
          <h2 id="hm-title"><Link to={'/invest/dashboard' + (market === 'us' ? '' : deskUrl(market))}><ChartLine className="rf-icon" aria-hidden="true" />投资决策仪表盘<ChevronRight size={16} aria-hidden="true" /></Link></h2>
          <div className="hm-switch">
            <Link className="rf-link" to={'/invest/dashboard' + deskUrl('global')}>全球对照</Link>
            <div className="rf-tabs hm-tabs" role="tablist" aria-label="选择市场" ref={tabs} onKeyDown={step}>
              {regions.map(m => <button key={m} type="button" role="tab" className="rf-tab" id={'hm-tab-' + m} aria-controls="hm-readings"
                aria-selected={m === market} tabIndex={m === market ? 0 : -1} onClick={() => pick(m)}>{tabName[m]}</button>)}
            </div>
          </div>
        </header>
        <div className="hm-dims hold-height" style={hold(540, 388)} id="hm-readings" role="tabpanel" aria-labelledby={'hm-tab-' + market} aria-busy={!slot}>
          {!slot && <p role="status" className="hm-note">正在读取{tabName[market]}六维读数…</p>}
          {(slot?.failed || empty) && <p role="alert" className="hm-note">暂时无法读取{tabName[market]}市场数据。
            <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
          {board && !empty && <>
            <MarketReadings key={key} board={board} open={open} />
            {missing > 0 && <p role="status" className="hm-note">有 {missing} 份数据暂不可用，其余按各自日期展示。
              <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
          </>}
        </div>
      </div>
      {board && !empty && <MarketPulse board={board} open={open} />}
      {board && detail && <DimensionDetail initial={detail} initialIndex={index > 0 ? index : undefined}
        board={board} close={() => setOpened(undefined)} />}
    </section>
    {children}
    <section id="invest-position-rules" className="rf-section hm-rules" aria-labelledby="hm-rules-title">
      <h2 id="hm-rules-title" className="rf-h2">仓位规则与压力信号</h2>
      <div className="rf-grid2">
        <div className="rf-panel rf-panel--pad hm-card" role="group" aria-label="宏观攻守">
          <div className="rf-panel__head"><ShieldCheck className="rf-icon" aria-hidden="true" />
            <Link to="/invest/macro-posture?market=us">宏观攻守 · 美国</Link>
            {summary && !evidence.postureIssue && <time className="rf-sub">{summary.date}</time>}</div>
          {summary && evidence.postureIssue ? <p role="status"><span className="rf-sub">暂停档位建议。{evidence.postureIssue}。</span>
              {!evidence.loading && <button type="button" aria-label="重试研究登记" onClick={evidence.retry}>重试</button>}</p>
          : summary ? <p><Dot tone={tierTone} /><strong>{tierLabel(summary.final)}</strong>
            <span className="rf-sub">{summary.official ? '月末正式' : '月中预估，月底可能变'}
              {summary.stale && ' · 待更新'}{summary.partial && ' · 部分缺失'}</span></p>
          : posture.data === null ? <p role="status"><span className="rf-sub">日线暂不可用。</span>
              <button type="button" aria-label="重试宏观攻守" onClick={posture.retry}>重试</button></p>
          : <p role="status"><span className="rf-sub">正在读取…</span></p>}
        </div>
        <div className="rf-panel rf-panel--pad hm-card" role="group" aria-label="全球市场有没有突然一起变差">
          <div className="rf-panel__head"><ChartLine className="rf-icon" aria-hidden="true" />
            <Link to="/monitor?tab=us-market&view=stress">全球市场有没有突然一起变差</Link>
            {snap && desc && <time className="rf-sub">{snap.latest.date}</time>}</div>
          {snap && desc ? <p><Dot tone={stressTone} /><strong>{desc.status}</strong>
            <span className="rf-sub">{desc.pct !== null && `各国监测的项目里，${desc.pct.toFixed(0)}% 最近两周突然变差。`}这个提醒不改变本月股票比例。{snap.stale && ' · 待更新'}{snap.partial && ' · 部分缺失'}</span></p>
          : stressDone ? <p role="status"><span className="rf-sub">压力数据暂不可用，无法判断是否触发。</span>
              <button type="button" aria-label="重试压力信号" onClick={() => setAttempt(n => n + 1)}>重试</button></p>
          : <p role="status"><span className="rf-sub">正在读取…</span></p>}
        </div>
      </div>
      <nav className="inv-links" aria-label="策略依据">
        <Link className="rf-link" to="/invest/daily">每日决策中心</Link>
        <Link className="rf-link" to="/invest/strategy">综合策略</Link>
        <Link className="rf-link" to="/invest/market-radar">市场雷达</Link>
        <Link className="rf-link" to="/invest/strategy/spec">策略说明书</Link>
        <Link className="rf-link" to="/invest/strategy-health">策略失效监测</Link>
      </nav>
    </section>
  </>
}

function MarketReadings({ board, open }: { board: Board; open: (key: DetailKey) => void }) {
  const [requestedTone, setFilter] = useState<Tone>()
  const focus = marketFocus(board)
  const links = topics(board.market)
  const signals = board.readings.map(r => ({ ...signalOf(r, board), id: r.id, metrics: r.metrics }))
  const filter = signals.some(s => s.tone === requestedTone) ? requestedTone : undefined
  const matched = signals.filter(s => !filter || filter === s.tone)
  const [all, setAll] = useState(isWide)
  // 筛选时全部列出；默认只露前两项
  const visible = filter || all ? matched : matched.slice(0, SHOWN)
  return <>
    {focus.dimension && <button className="rf-row hm-focus" data-tone={focus.tone} type="button" aria-haspopup="dialog"
      onClick={() => open(focus.dimension)}>
      <span>
        <span className="hm-focus-title"><Dot tone={focus.tone} /><b>{indices[board.market]} · {toneNames[focus.tone]}：{focus.fact}</b></span>
        <span className="rf-sub">{focus.action}</span>
      </span>
      <time className="rf-sub">{focus.date}</time>
      <ChevronRight className="inv-go" size={16} aria-hidden="true" />
    </button>}
    {!focus.dimension && <p className="rf-row hm-gap"><Dot tone="unknown" /><b>{indices[board.market]} · {focus.fact}</b> <span className="rf-sub">{focus.action}</span></p>}
    <div className="rf-seg hm-filters" role="group" aria-label="按信号筛选六维读数">
      <button type="button" aria-pressed={!filter} onClick={() => setFilter(undefined)}>全部 {signals.length}</button>
      {filters.map(tone => {
        const count = signals.filter(s => s.tone === tone).length
        return count > 0 && <button key={tone} type="button" aria-pressed={filter === tone}
          onClick={() => setFilter(filter === tone ? undefined : tone)}><Dot tone={tone} />{toneNames[tone]} {count}</button>
      })}
    </div>
    <div className="hm-columns rf-sub" aria-hidden="true">
      <span>看什么</span><span>近期走势</span><span>最新的数</span><span>现在怎样</span><span>数据日期</span><span>专题</span>
    </div>
    <ul className="hm-grid" aria-label={tabName[board.market] + '六维读数 · ' + indices[board.market]}>
      {visible.map(({ id, word, tone, metric: m, last }) =>
        <li key={id} data-tone={tone}>
          <div className="hm-row">
            <span className="hm-label">
              <button type="button" aria-haspopup="dialog" aria-label={'查看'+headings[id]+'详情'}
                aria-describedby={last ? `hm-metric-${id} hm-value-${id} hm-state-${id} hm-date-${id}` : `hm-value-${id} hm-state-${id}`}
                onClick={() => open(id)}>{headings[id]}</button>
              {last && <small className="rf-sub" id={'hm-metric-' + id}>{m.label}</small>}
            </span>
            <span className="hm-trend">{last && <ReadingTrend metric={m} />}</span>
            <span className="hm-value" id={'hm-value-' + id}>{last ? <><strong>{number(last[1]).replace('-', '−')}</strong><span className="rf-sub">{m.unit}</span></> : <span className="rf-sub">暂无读数</span>}</span>
            <span className="hm-status" id={'hm-state-' + id}><span className="hm-state"><Dot tone={tone} />{word}</span>
              {last && tone !== 'unknown' && change(m,board.day) && <small className="rf-sub">{deltaText(m,board.day)}</small>}</span>
            {last && <time className="rf-sub" id={'hm-date-' + id}>{last[0]}</time>}
          </div>
          <Link className="hm-topic" to={links[id].to} aria-label={headings[id] + '专题：' + links[id].title}
            title={links[id].title}><ArrowUpRight size={16} aria-hidden="true" /></Link>
        </li>)}
    </ul>
    {!filter && signals.length > SHOWN && <button type="button" className="rf-row hm-more" aria-expanded={all} onClick={() => setAll(v => !v)}>
      {all ? `收起，只看前 ${SHOWN} 项` : `再看 ${signals.length - SHOWN} 项：${signals.slice(SHOWN).map(s => headings[s.id]).join('、')}`}
    </button>}
    <p className="rf-row rf-sub hm-help">点击查看历史走势 · 小图各自缩放，最多显示 30 期</p>
  </>
}

function ReadingTrend({ metric }: { metric: Metric }) {
  const points = metric.points.slice(-30)
  if (points.length < 3) return <span aria-label="历史样本不足">—</span>
  const start = Date.parse(points[0][0])
  const span = Date.parse(points[points.length - 1][0]) - start
  if (!(span > 0)) return <span aria-label="历史样本不足">—</span>
  const values = points.map(([, value]) => value)
  const low = Math.min(...values)
  const range = Math.max(...values) - low
  const path = points.map(([day, value]) => [
    3 + (Date.parse(day) - start) / span * 104,
    range ? 29 - (value - low) / range * 24 : 17,
  ])
  const line = path.map(([x,y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ')
  return <svg viewBox="0 0 110 36" aria-hidden="true" fill="none">
    <title>{points[0][0]} 至 {points[points.length - 1][0]}，{points.length} 期</title>
    <polyline stroke="currentColor" strokeWidth="1.8" points={line} strokeLinejoin="round" />
  </svg>
}
