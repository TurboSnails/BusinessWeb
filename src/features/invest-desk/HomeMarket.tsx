import { useEffect, useId, useState } from 'react'
import { ArrowUpRight, BookOpen, ChartNoAxesCombined, ChevronRight, CircleAlert, CircleCheck, Compass, HeartPulse, Radar } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { localToday } from '../invest-start/checks'
import { STRESS_SIGNAL } from '../macro/indicatorRegistry'
import { tierLabel } from '../macro-posture/composite/timeline/dailyMath'
import { change, deltaText, headings, loadBoards, number, regions, type Board } from './model'
import { useDeskPosture } from './posture'
import { marketFocus, signalOf, toneNames, type Tone } from './decision'
import { stressPhase } from '../us-market/stressPhase'
import { describeStress } from './stress'
import { indices } from './structure'
import type { Metric } from './types'
import { DimensionDetail, MarketPulse, type DetailKey } from './DimensionDetail'
import { deskUrl, topics } from './topics'
import './homeMarket.css'

const tabName = { us: 'SPY', qqq: 'QQQ', cn: 'A股', hk: '港股' } as const
const tierTones = { offense: 'support', 'lean-offense': 'mild', neutral: 'neutral', 'lean-defense': 'watch', defense: 'risk' }
const filters = Object.keys(toneNames) as Tone[]
type Slot = { boards?: Board[]; failed?: boolean }

export function HomeMarket() {
  const [params,setParams] = useSearchParams()
  const market = regions.find(m=>m===params.get('market')) ?? 'us'
  const [day, setDay] = useState(() => localToday())
  const [attempt, setAttempt] = useState(0)
  const [slots, setSlots] = useState<Record<string, Slot>>({})
  const posture = useDeskPosture(true, day, 0)
  const key = market + '|' + day

  useEffect(() => {
    const tick = () => setDay(localToday())
    window.addEventListener('focus', tick)
    const id = window.setInterval(tick, 60000)
    return () => { window.removeEventListener('focus', tick); window.clearInterval(id) }
  }, [])

  // 只在没有缓存（或重试）时请求。切换市场会中止上一次请求，旧结果不会覆盖当前。
  const have = !!slots[key]?.boards && attempt === 0
  useEffect(() => {
    if (have) return
    const c = new AbortController()
    loadBoards(market, day, c.signal, attempt > 0).then(boards => {
      if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { boards } }))
    }).catch(() => { if (!c.signal.aborted) setSlots(s => ({ ...s, [key]: { failed: true } })) })
    return () => c.abort()
  }, [market, day, attempt, key, have])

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
  const summary = posture.data?.summary
  // 压力信号与市场无关：当前市场还在读取时，沿用同一天已读到的结果，避免闪烁。
  const sameDay = Object.entries(slots).filter(([k]) => k.endsWith('|' + day)).map(([, v]) => v)
  const stressBoard = (slot?.boards ?? sameDay.find(v => v.boards)?.boards)?.[0]
  const snap = stressBoard?.stress
  const stressDone = !!stressBoard || slot?.failed
  const desc = snap ? describeStress(snap) : undefined
  const phase = snap && stressPhase(snap.latest, { stale: snap.stale })
  const stressTone = phase === 'cross' ? 'risk' : phase === 'carry' ? 'watch' : phase === 'off' && !snap?.partial ? 'neutral' : 'unknown'
  const tierTone = summary?.final && !summary.stale && !summary.partial
    ? tierTones[summary.final] : 'unknown'

  return <section className="hm" aria-labelledby="hm-title">
    <div className="hm-panel">
      <header className="hm-head">
        <h2 id="hm-title"><Link to={'/invest/dashboard' + (market === 'us' ? '' : deskUrl(market))}><ChartNoAxesCombined size={21} aria-hidden="true" />投资决策仪表盘 <ArrowUpRight size={18} aria-hidden="true" /></Link></h2>
        <div className="hm-tabs" role="group" aria-label="选择市场">
          {regions.map(m => <button key={m} type="button" aria-pressed={m === market} onClick={() => pick(m)}>{tabName[m]}</button>)}
          <Link to={'/invest/dashboard' + deskUrl('global')}>全球对照 ↗</Link>
        </div>
      </header>

      <div className="hm-dims" aria-busy={!slot}>
        {!slot && <p role="status" className="hm-note">正在读取{tabName[market]}六维读数…</p>}
        {(slot?.failed || empty) && <p role="alert" className="hm-note">暂时无法读取{tabName[market]}市场数据。
          <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
        {board && !empty && <>
          <MarketReadings key={key} board={board} />
          {missing > 0 && <p role="status" className="hm-note">有 {missing} 份数据暂不可用，其余按各自日期展示。
            <button type="button" aria-label="重试六维读数" onClick={() => setAttempt(n => n + 1)}>重试</button></p>}
        </>}
      </div>
    </div>
    <section id="invest-position-rules" className="hm-rules" aria-label="仓位规则与压力信号">
      <h3>仓位规则与压力信号</h3>
      <div className="hm-side">
        <div className="hm-card" aria-label="宏观攻守" data-tone={tierTone}>
          <Link to="/invest/macro-posture?market=us">宏观攻守 · 美国 ↗</Link>
          {summary ? <p><strong>{tierLabel(summary.final)}</strong>
            <small><time>{summary.date}</time> · {summary.official ? '月末正式' : '月中预估'}
              {summary.stale && ' · 待更新'}{summary.partial && ' · 部分缺失'}</small></p>
          : posture.data === null ? <p role="status"><small>日线暂不可用。</small>
              <button type="button" aria-label="重试宏观攻守" onClick={posture.retry}>重试</button></p>
          : <p role="status"><small>正在读取…</small></p>}
        </div>
        <div className="hm-card" aria-label={STRESS_SIGNAL.name} data-tone={stressTone}>
          <Link to="/monitor?tab=us-market&view=stress">{STRESS_SIGNAL.name} ↗</Link>
          {snap && desc ? <p><strong>{desc.status}{desc.pct !== null && ' · 分项触线占比 ' + desc.pct.toFixed(0) + '%'}</strong>
            <small><time>{snap.latest.date}</time>{snap.stale && ' · 待更新'}{snap.partial && ' · 部分缺失'}</small></p>
          : stressDone ? <p role="status"><small>压力数据暂不可用，无法判断是否触发。</small>
              <button type="button" aria-label="重试压力信号" onClick={() => setAttempt(n => n + 1)}>重试</button></p>
          : <p role="status"><small>正在读取…</small></p>}
        </div>
      </div>
      <nav className="hm-strategy" aria-label="策略依据">
        <Link to="/invest/strategy"><Compass aria-hidden="true" />综合策略</Link>
        <Link to="/invest/market-radar"><Radar aria-hidden="true" />市场雷达</Link>
        <Link to="/invest/strategy/spec"><BookOpen aria-hidden="true" />策略说明书</Link>
        <Link to="/invest/strategy-health"><HeartPulse aria-hidden="true" />策略失效监测 ↗</Link>
      </nav>
    </section>
  </section>
}

function MarketReadings({ board }: { board: Board }) {
  const [requestedTone, setFilter] = useState<Tone>()
  const [detail, open] = useState<DetailKey>()
  const focus = marketFocus(board)
  const FocusIcon = focus.tone === 'support' ? CircleCheck : CircleAlert
  const links = topics(board.market)
  const signals = board.readings.map(r => ({ ...signalOf(r, board), id: r.id, metrics: r.metrics }))
  const filter = signals.some(s => s.tone === requestedTone) ? requestedTone : undefined
  const visible = signals.filter(s => !filter || filter === s.tone)
  const selected = signals.find(s => s.id === detail)
  const index = selected?.metrics.indexOf(selected.metric)
  return <>
    {focus.dimension && <button className="hm-focus" data-tone={focus.tone} type="button" aria-haspopup="dialog"
      onClick={() => open(focus.dimension)}>
      <FocusIcon size={21} aria-hidden="true" />
      <span>
        <span className="hm-focus-title">
          <b>{indices[board.market]} · {toneNames[focus.tone]}</b>
          <strong>{focus.fact}</strong>
          <small>{focus.date}</small>
        </span>
        <span className="hm-action">{focus.action}</span>
      </span>
      <ChevronRight size={19} aria-hidden="true" />
    </button>}
    <div className="hm-filters" role="group" aria-label="按信号筛选六维读数">
      <button type="button" aria-pressed={!filter} onClick={() => setFilter(undefined)}>全部 {signals.length}</button>
      {filters.map(tone => {
        const count = signals.filter(s => s.tone === tone).length
        return count > 0 && <button key={tone} type="button" data-tone={tone} aria-pressed={filter === tone}
          onClick={() => setFilter(filter === tone ? undefined : tone)}><i aria-hidden="true" />{toneNames[tone]} {count}</button>
      })}
    </div>
    <div className="hm-columns" aria-hidden="true">
      <span>维度与指标</span><span>近期走势</span><span>最新读数</span><span>信号状态</span><span>数据日期</span><span>专题</span>
    </div>
    <ul className="hm-grid" aria-label={tabName[board.market] + '六维读数 · ' + indices[board.market]}>
      {visible.map(({ id, status, tone, metric: m, last }) =>
        <li key={id} data-tone={tone}>
          <button type="button" aria-haspopup="dialog" aria-label={'查看'+headings[id]+'详情'}
            aria-describedby={'hm-reading-' + id} onClick={() => open(id)}>
            <span className="hm-row" id={'hm-reading-' + id}>
              <span className="hm-label"><b>{headings[id]}</b><span className="hm-state">{status}</span></span>
              {last && <small className="hm-metric">{m.label}</small>}
              <span className="hm-trend">{last && <ReadingTrend metric={m} />}</span>
              <span className="hm-value">{last ? <>
                <span><strong>{number(last[1])}</strong>{m.unit}</span>
                {tone !== 'unknown' && change(m,board.day) && <small>{deltaText(m,board.day)}</small>}
              </> : <span>暂无读数</span>}</span>
              {last && <time>{last[0]}</time>}
            </span>
          </button>
          <Link className="hm-topic" to={links[id].to} aria-label={headings[id] + '专题：' + links[id].title}
            title={links[id].title}><ArrowUpRight size={17} aria-hidden="true" /></Link>
        </li>)}
    </ul>
    <p className="hm-help">点击查看历史走势 · 小图各自缩放，最多显示 30 期</p>
    <MarketPulse board={board} open={open}/>
    {detail && <DimensionDetail initial={detail} initialIndex={index !== undefined && index > 0 ? index : undefined}
      board={board} close={() => open(undefined)} />}
  </>
}

function ReadingTrend({ metric }: { metric: Metric }) {
  const uid = useId()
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
    <defs><linearGradient id={uid} x1="0" x2="0" y1="0" y2="1">
      <stop stopColor="currentColor" stopOpacity=".18" /><stop offset="1" stopColor="currentColor" stopOpacity="0" />
    </linearGradient></defs>
    <polygon points={'3,36 ' + line + ' 107,36'} fill={'url(#' + uid + ')'} />
    <polyline stroke="currentColor" strokeWidth="1.7" points={line} strokeLinejoin="round" />
    <circle cx="107" cy={path[path.length - 1][1]} r="2.6" fill="currentColor" />
  </svg>
}
