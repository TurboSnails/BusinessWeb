import React, { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, ChevronRight, ChartNoAxesCombined, Factory, Globe2, Layers3, Scale, Waves } from 'lucide-react'
import { Dialog } from '../../components/ui/Dialog'
import { age, change, headings, number, signed, stale, summarize, type Board } from './model'
import { topics } from './topics'
import { indices, markets } from './structure'
import type { Metric, Point, Reading } from './types'

const icons = { valuation: Scale, macro: Globe2, liquidity: Waves, earnings: Factory, trend: Activity, themes: Layers3 }

function Line({ points, large = false }: { points: Point[]; large?: boolean }) {
  const id = useId().replace(/:/g, '')
  if (points.length < 2) return null
  const values = points.map(p => p[1])
  const min = Math.min(...values), max = Math.max(...values)
  const w = large ? 560 : 116, h = large ? 132 : 46
  const y = (n: number) => max === min ? h/2 : h-5-(n-min)/(max-min)*(h-10)
  const coords = values.map((v,i) => (4+(w-8)*i/(values.length-1)).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')
  return <svg className={large ? 'idk-plot' : 'idk-spark'} aria-hidden="true" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor="currentColor" stopOpacity=".25"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/>
    </linearGradient></defs>
    {large && [0.1,0.5,0.9].map(t => <line key={t} x1="0" x2={w} y1={h*t} y2={h*t} stroke="currentColor" strokeDasharray="3 5" opacity=".24"/>)}
    <polygon points={`4,${h} ${coords} ${w-4},${h}`} fill={'url(#'+id+')'}/>
    <polyline points={coords} stroke="currentColor" vectorEffect="non-scaling-stroke" fill="none" strokeWidth={large ? 2.2 : 1.7} strokeLinejoin="round"/>
    <circle cx={w-4} cy={y(values[values.length-1])} r={large ? 3.6 : 2.6} fill="currentColor" />
  </svg>
}
function deltaText(m: Metric, day: string) {
  const diff = change(m, day)
  if (!diff) return stale(m, day) ? '等待更新' : '暂无同期对比'
  return (diff.weekly ? '较上周 ' : '较上期 ') + signed(diff.delta) + diff.unit
}
export function Headline({ board, range, setRange }: { board: Board; range: number; setRange: (days: number) => void }) {
  const { daily, market, day, fund } = board
  const end = daily.at(-1)
  const pts = daily.slice(-range - 1)
  const first = pts[0]
  const recent = end && age(day, end[0]) <= 5
  const high = Math.max(...pts.map(p => p[1]))
  const { missing, late, items } = summarize(board)
  const labels = board.readings.filter(r => r.metrics.length && r.state !== '资料不足' && !stale(r.metrics[0], day))
  const breadth = labels.find(r => r.id === 'trend')?.metrics[0]
  const width = breadth?.label.includes('占比') ? breadth.points.at(-1)?.[1] : undefined
  return <div className="idk-hero">
    <div className="idk-quote">
      <div className="idk-row"><strong>{fund && <span className="idk-ticker">{fund}</span>}<span>{indices[market]}</span></strong><div className="idk-period" role="group" aria-label="行情区间">
        {[20,60,120,250].map(n => <button key={n} type="button" aria-pressed={range===n} onClick={()=>setRange(n)}>{n}日</button>)}
      </div></div>
      {end && first ? <>
        <div className="idk-level">{fund && '$'}{number(end[1])} <span>{pts.length > 1 ? signed((end[1]/first[1]-1)*100)+'%' : '—'}</span></div>
        <Line points={pts} large />
        <div className="idk-row"><small>{first[0]}</small><small>{pts.length - 1} 个交易日 · {fund ? '复权收盘' : '价格指数'}</small><small>{end[0]}{!recent && ' · 待更新'}</small></div>
      </> : <p>暂无有效指数日线</p>}
    </div>
    <div className="idk-brief">
      <span className="idk-kicker"><ChartNoAxesCombined size={16} aria-hidden="true"/> 市场速览</span>
      <h2>{labels.length ? labels.filter(r => r.id !== 'trend').slice(0,3).map(r =>
        r.state === '仅报读数' ? r.metrics[0].label + ' ' + number(r.metrics[0].points.at(-1)![1]) + r.metrics[0].unit : r.state).join('，') || '市场宽度观察' : '暂无可用的近期判断'}</h2>
      {width !== undefined && <p>站上 200 日均线的成分股占 {number(width)}%{width <= 50 ? '，未过半' : ''}。</p>}
      {end && pts.length > 1 && <p>区间最高收盘 {number(high)}{fund ? ' 美元' : ' 点'}，期末距高点 {number((1-end[1]/high)*100)}%。</p>}
      <p>{6-missing.length} / 6 维有读数 · {items.length} 项指标{late.length > 0 && ' · '+late.length+' 项待更新'}</p>
      <details><summary>数据范围与时效</summary><p>{fund ? '图表采用站内 ' + fund + ' 美元复权收盘价，含分红再投资。估值和市场宽度看对应指数。' :
          (market === 'hk' ? '站内恒指日线' : '指数全景日线，2026-11-10 及以前为未独立核验的缓存') + '。指数回报不含股息。'}区间按实际收盘观测数计算。以 {day} 为准，日、周、月、季频观测分别超过 5、12、62、145 个自然日标为待更新。日期为观测期或行情日，月初日期可能代表整月。图表按观测顺序排列，实际间隔可能不等。只描述已知数据，不合成买卖评分。</p>
        {late.map(m => <p key={m.label}>{m.label} · {m.points.at(-1)?.[0]}</p>)}
      </details>
    </div>
  </div>
}

export function statusOf(r: Reading, day: string) {
  return !r.metrics.length || r.state === '资料不足' ? '资料不足' : stale(r.metrics[0], day) ? '待更新' : r.state
}
function MetricDetails({ m, day }: {m: Metric; day: string}) {
  const last = m.points.at(-1)!
  const diff = change(m, day)
  return <article className="idk-metric">
    <div className="idk-row"><b>{m.label}</b><strong>{number(last[1])}{m.unit}</strong></div>
    <small>{last[0]} · {m.frequency}频 · {deltaText(m, day)}{diff && '（基期 '+diff.previous[0]+'）'}</small>
    {m.points.length > 1 && <Line points={m.points} large/>}
    <p>{m.note}</p>
    <p>来源　{m.url && /^https:\/\//.test(m.url) ? <a href={m.url} target="_blank" rel="noreferrer">{m.source} ↗</a> : m.source}
      {m.releasedAt && ' · 发布于 '+m.releasedAt}</p>
    {m.points.length > 1 && <details><summary>历史数值 · {m.points.length} 期</summary>
      <ol>{m.points.slice().reverse().map(([d,v]) => <li className="idk-row" key={d}><time>{d}</time><span>{number(v)}{m.unit}</span></li>)}</ol>
    </details>}
  </article>
}
export function Readings({ board, previous }: { board: Board; previous?: Board }) {
  const { day, readings } = board
  const [detail, open] = useState<Reading>()
  const { moves } = summarize(board)
  const links = topics(board.market)
  return <>
    <div className="idk-row idk-caption"><h2>六维观察</h2><small>点卡片进入专题，点「查看依据」核对数据</small></div>
    <div className="idk-grid">{readings.map(r => {
      const m = r.metrics[0], last = m?.points.at(-1), Icon = icons[r.id]
      const status = statusOf(r, day)
      const old = previous?.readings.find(x => x.id === r.id)?.metrics[0]
      const oldPoint = old?.points.at(-1)
      const link = links[r.id]
      const forward = board.market === 'qqq' && r.id === 'valuation' ?
        r.metrics.find(metric => metric.label === '纳指100远期PE')?.points.at(-1) : undefined
      return <article key={r.id} className="idk-tile">
        <Link className="idk-topic" to={link.to} aria-label={headings[r.id]+' · '+link.title}>
        <span className="idk-row"><b><Icon size={17} aria-hidden="true"/>{headings[r.id]}</b>
          <span className={'idk-state'+(status==='待更新'||status==='资料不足'?' idk-dim':'')}>{status}</span></span>
        <span className="idk-question">{link.question}</span>
        {m && last ? <>
          <span className="idk-label">{m.label}</span>
          <span className="idk-row"><strong>{number(last[1])}<small>{m.unit}</small></strong>{forward && forward[0] === last[0] ? <small>远期 PE {number(forward[1])} 倍</small> : <Line points={m.points.slice(-40)}/>}</span>
          <span className="idk-row idk-foot"><span>{old && oldPoint && old.label === m.label && old.unit === m.unit && oldPoint[0] < last[0] && !stale(m, day)
            ? '较上次保存 '+ signed(last[1]-oldPoint[1]) + (m.unit === '%' ? '个百分点' : m.unit) : deltaText(m, day)}</span>
          <time>{last[0]}</time></span>
        </> : <span className="idk-label">{r.observation}</span>}
        <span className="idk-destination">{link.title} <ArrowUpRight size={15} aria-hidden="true"/></span>
        </Link>
        <button className="idk-evidence" type="button" onClick={()=>open(r)} aria-label={'查看'+headings[r.id]+'详情'}>查看依据 <ChevronRight size={13} aria-hidden="true"/></button>
      </article>
    })}</div>
    <section className="idk-block"><h2>本周变化</h2>
      {moves.length ? moves.map(({metric, id, diff}) => <button type="button" key={id} className="idk-change" onClick={()=>open(readings.find(r=>r.id===id))}>
        <span>{headings[id]}</span><b>{metric.label}</b><small>{diff.previous[0].slice(5)} → {metric.points.at(-1)?.[0].slice(5)}</small>
        <strong>{signed(diff.delta)}{diff.unit}</strong><ArrowUpRight size={15} aria-hidden="true"/>
      </button>) : <p>最近一周没有可比的变化记录。</p>}
      <small>每维选一项最近变化。日频数据对照 7 至 10 天前，周频对照相隔 5 至 10 天的上期。低频数据见各维度详情。</small>
    </section>
    {detail && <Dialog open onClose={()=>open(undefined)} title={markets[board.market]+' · '+headings[detail.id]} className="idk-dialog"
      actions={<><Link to={links[detail.id].to}>{links[detail.id].title} ↗</Link><button type="button" className="idk-action" onClick={()=>open(undefined)}>关闭</button></>}>
      <div className="idk-details">
        <b>{statusOf(detail, day)}{detail.metrics.length > 0 && stale(detail.metrics[0], day) && ' · 以下为旧读数'}</b>
        <p>{detail.observation}</p><p className="idk-counter"><b>复核条件　</b>{detail.counter}</p>
        {detail.metrics.map(m => <MetricDetails m={m} day={day} key={m.label}/>)}
      </div>
    </Dialog>}
  </>
}
