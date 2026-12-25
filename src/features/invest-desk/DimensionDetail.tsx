import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ChevronRight, Activity, ChartNoAxesColumn } from 'lucide-react'
import { Dialog } from '../../components/ui/Dialog'
import { plainStatus } from './plainStatus'
import { age, change, deltaText, headings, number, signed, stale, staleAfter, statusOf } from './marketMetrics'
import type { Board } from './model'
import { indices, markets } from './structure'
import { topics } from './topics'
import { MetricHistory } from './MetricHistory'
import type { Dimension, Metric } from './types'
import './dimensionDetail.css'

export type DetailKey = Dimension | 'mood' | 'activity'
type Open = (key:DetailKey)=>void
const moodTitle = (board:Board) => board.market==='hk' ? '风险偏好代理' : '市场情绪'
const hotTitle = (board:Board) => board.market==='hk' ? '南向成交' : '交易热点'
const late = (day:string,date:string) => age(day,date)>staleAfter.日

export function MarketPulse({board,open}:{board:Board;open:Open}) {
  const mood = board.mood?.[0], point = mood?.points.at(-1)
  const tape = board.activity?.[0], lead = tape?.rows[0]
  return <div className="dx-pulse">
    <button type="button" onClick={()=>open('mood')} aria-haspopup="dialog">
      <b><Activity size={15} aria-hidden="true"/>{moodTitle(board)}<ChevronRight size={15} aria-hidden="true"/></b>
      {mood && point ? <><span>{mood.label} <strong>{number(point[1])}{mood.unit}</strong></span>
        <small>{point[0]} · {stale(mood,board.day)?'待更新':deltaText(mood,board.day)}</small></> : <small>暂无可用读数</small>}
    </button>
    <button type="button" onClick={()=>open('activity')} aria-haspopup="dialog">
      <b><ChartNoAxesColumn size={15} aria-hidden="true"/>{hotTitle(board)}<ChevronRight size={15} aria-hidden="true"/></b>
      {tape && lead ? <><span>{lead.name} <strong>{lead.value}</strong></span>
        <small>{tape.date} · {tape.title}{late(board.day,tape.date)&&' · 待更新'}</small></> : <small>暂无可核实的榜单</small>}
    </button>
  </div>
}

function ActivityLists({board}:{board:Board}) {
  if (!board.activity?.length) return <p>这份快照没有可用的交易榜单。可在产业主线中查看样本的相对表现。</p>
  return <div className="dx-lists">{board.activity.map(group=>
    <section key={group.title}>
      <h3><Link to={group.to}>{group.title} ↗</Link> <small>{group.date}{late(board.day,group.date)&&' · 待更新，仅供回看'}</small></h3>
      <ol>{group.rows.map((row,i)=>
        <li key={i}><b>{row.name}</b><strong>{row.value}</strong><small>{row.detail}</small></li>
      )}</ol>
      <small>{group.note} 来源　{group.source}</small>
    </section>
  )}</div>
}

function Leaders({metrics,day,select}:{metrics:Metric[];day:string;select:(index:number)=>void}) {
  if (!metrics.length) return null
  return <section className="dx-leaders">
    <h3>同日样本对比 <small>{metrics[0].points.at(-1)?.[0]} · 点选查看依据</small></h3>
    {metrics.map((metric,i)=>{
      const last = metric.points.at(-1)!
      const diff = change(metric,day)
      return <button type="button" key={metric.label} onClick={()=>select(i)}>
        <span>{metric.label}</span>
        <strong>{metric.unit==='个百分点'?signed(last[1]):number(last[1])}{metric.unit}</strong>
        <small>{diff ? deltaText(metric,day) : stale(metric,day)?'待更新':'查看依据'} ›</small>
      </button>
    })}
  </section>
}

function Chart({metric,day}:{metric:Metric;day:string}) {
  return <>
    <MetricHistory metric={metric} day={day}/>
    <div className="dx-source">
      <p>{metric.note}</p>
      <small>来源　{metric.url && /^https:\/\//.test(metric.url) ?
        <a href={metric.url} target="_blank" rel="noreferrer">{metric.source} ↗</a> : metric.source}
        {metric.releasedAt && ' · 发布于 '+metric.releasedAt}</small>
    </div>
  </>
}

const MIN_RANK = 20
/** 顶部说明跟随所选指标：最新读数、日期与本序列分位（与图表的「全部」范围一致）。 */
export function describeMetric(metric:Metric, day:string) {
  const points = metric.points, last = points.at(-1)
  if (!last) return '暂无有效观测。'
  const value = (metric.unit==='个百分点'?signed(last[1]):number(last[1]))+metric.unit
  const head = '最新 '+value+'（'+last[0]+(stale(metric,day)?'，已超过更新期限':'')+'）'
  if (points.length < 2) return head+'，只有这一个观测，看不出历史位置。'
  const span = points.length+' 个'+metric.frequency+'度观测（'+points[0][0]+' 至 '+last[0]+'）'
  if (points.length < MIN_RANK) return head+'。共 '+span+'，不足 '+MIN_RANK+' 个，不计算分位。'
  const pct = Math.round(points.filter(p=>p[1]<=last[1]).length/points.length*100)
  return head+'，在 '+span+'中分位约 '+pct+'%。'
}

function indexMetric(board:Board):Metric[] {
  if (!board.daily.length) return []
  return [{label:(board.fund??indices[board.market])+' · '+(board.fund?'复权收盘':'收盘点位'),
    points:board.daily,unit:board.fund?' 美元':'点',frequency:'日',
    source:board.fund?'组合行情':board.market==='cn'?'指数全景':'恒指日线',
    note:board.fund?'美元复权收盘，含分红再投资。':'价格指数，不含股息。'}]
}

export function DimensionDetail({board,initial,initialIndex,close,archived=false}:{
  board:Board;initial:DetailKey;initialIndex?:number;close:()=>void;archived?:boolean
}) {
  const [kind,setKind] = useState(initial)
  const [index,setIndex] = useState<number|null>(initialIndex??null)
  const [rolling,setRolling] = useState(false)
  const detail = useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const scroller = detail.current?.parentElement
    if (scroller) scroller.scrollTop = 0
  },[kind,index,rolling])
  const {market,day} = board
  const r = board.readings.find(row=>row.id===kind)
  const topic = r && topics(market)[r.id]
  const title = kind==='mood'?moodTitle(board):kind==='activity'?hotTitle(board):headings[kind]
  const metrics = kind==='mood' ? board.mood??[] : [...(r?.metrics??[]),...(kind==='trend'?indexMetric(board):[])]
  const selected = metrics[index??0]
  const weekly = kind==='themes' && market==='qqq' && selected
    ? board.rotation?.find(m=>selected.label.split(' ').includes(m.label.split(' ')[0])) : undefined
  const metric = rolling && weekly ? weekly : selected
  const leaders = kind==='themes' && index===null && metrics.length>1
  // 选了首项以外的指标（或产业主线的某个样本）时，顶部说明改为这项指标本身
  const focus = metric && index!==null && (index>0 || kind==='themes' || rolling) ? metric : undefined
  const other = kind==='activity'?'themes':kind==='themes'?'activity':kind==='mood'?'trend':kind==='trend'||kind==='liquidity'?'mood':null
  const jump = (next:DetailKey) => { setKind(next); setIndex(null); setRolling(false) }
  return createPortal(<Dialog open onClose={close} title={markets[market]+' · '+title} size="lg" className="dx-dialog"
    actions={<>
      {other && <button type="button" onClick={()=>jump(other)}>{other==='mood'?moodTitle(board):other==='activity'?hotTitle(board):headings[other]}</button>}
      {topic && <Link to={topic.to}>{topic.title} ↗</Link>}
      <button type="button" className="dx-close" onClick={close}>关闭</button>
    </>}>
    <div className="dx-detail" ref={detail} key={kind}>
      {archived && <p className="dx-warning">复盘快照 · {day}。时效按保存日计算，专题链接打开最新资料。</p>}
      {r && (focus ? <div className="dx-intro" aria-live="polite">
        <b>{focus.label}</b> {describeMetric(focus,day)}
        {kind!=='themes' && <small className="dx-intro-note">以上是单项读数。维度判断「{plainStatus(statusOf(r,day))}」及其依据，切回首项「{metrics[0].label}」查看。</small>}
      </div> : <div className="dx-intro" aria-live="polite">
        <b>{plainStatus(statusOf(r,day))}</b> {r.metrics[0] && stale(r.metrics[0],day)?'以下为历史观察。':''}{r.observation}
      </div>)}
      {kind==='activity' ? <ActivityLists board={board}/> : leaders ?
        <Leaders metrics={metrics} day={day} select={setIndex}/> :
        metric ? <>
          {kind==='themes' && metrics.length>1 && <button className="dx-back" type="button" onClick={()=>{setIndex(null);setRolling(false)}}>← 返回样本对比</button>}
          {metrics.length>1 ? <label className="dx-select">指标
            <select aria-label="切换指标" value={index??0} onChange={e=>{setIndex(Number(e.target.value));setRolling(false)}}>
              {metrics.map((m,i)=><option value={i} key={m.label}>{m.label}（{rolling && weekly ? '近一个月' : m.points.length+' 期'}）</option>)}
            </select>
          </label> : <h3>{metric.label}</h3>}
          {weekly && <button type="button" className="dx-back" onClick={()=>setRolling(!rolling)}>{rolling?'返回近一个月读数':'查看滚动四周相对走势 →'}</button>}
          {rolling && weekly && <h3>{weekly.label}</h3>}
          {kind==='mood' && <p>{market==='hk'?'使用恒指回撤和已实现波动观察市场压力，缺少直接的情绪调查。':market==='cn'?'观察涨跌停结构与期权交易，三个指标各有不同含义。':'美国市场整体读数，SPY 与 QQQ 共用。'}</p>}
          <Chart key={metric.label} metric={metric} day={day}/>
        </> : <p>没有可供比较的同口径观测。</p>}
      {r && <p className="dx-counter"><b>复核条件</b>　{r.counter}</p>}
    </div>
  </Dialog>,document.body)
}
