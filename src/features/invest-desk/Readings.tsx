import React, { useId, useState } from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, Factory, Globe2, Layers3, Scale, Waves } from 'lucide-react'
import PlainFold from '../../components/PlainFold'
import { DimensionDetail, MarketPulse, type DetailKey } from './DimensionDetail'
import { age, deltaText, headings, number, signed, stale, summarize, type Board } from './model'
import { topics } from './topics'
import { Signal } from './DecisionBrief'
import { signalOf, toneNames, type Tone } from './decision'
import { indices } from './structure'
import type { Point } from './types'

const icons = { valuation: Scale, macro: Globe2, liquidity: Waves, earnings: Factory, trend: Activity, themes: Layers3 }

function Line({ points, large = false }: { points: Point[]; large?: boolean }) {
  const id = useId().replace(/:/g, '')
  // 小图少于 3 个点只会画成一条斜线，看着像在涨，不画
  if (points.length < (large ? 2 : 3)) return null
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
export function Headline({ board, range, setRange, children }: { children?: React.ReactNode; board: Board; range: number; setRange: (days: number) => void }) {
  const { daily, market, day, fund } = board
  const end = daily.at(-1)
  const pts = daily.slice(-range - 1)
  const first = pts[0]
  const recent = end && age(day, end[0]) <= 5
  const high = Math.max(...pts.map(p => p[1]))
  const change = end && first && pts.length > 1 ? (end[1]/first[1]-1)*100 : null
  const { late, items } = summarize(board)
  const usable = board.readings.filter(r => signalOf(r, board).tone !== 'unknown').length
  return <div className="idk-hero">
    {children || <div className="idk-decision"><h2>历史快照</h2><p>仅展示保存时的指标，不套用当前的配置建议。</p></div>}
    <div className="idk-quote">
      <div className="idk-row"><strong>{fund && <span className="idk-ticker">{fund}</span>}<span>{indices[market]}</span></strong><div className="idk-period" role="group" aria-label="行情区间">
        {[20,60,120,250].map(n => <button key={n} type="button" aria-pressed={range===n} onClick={()=>setRange(n)}>{n}日</button>)}
      </div></div>
      {end && first ? <>
        <div className="idk-level">{fund && '$'}{number(end[1])} <span>区间涨跌 <b>{change === null ? '—' : signed(change)+'%'}</b></span></div>
        <Line points={pts} large />
        <div className="idk-row"><small>{first[0]}</small><small>{pts.length - 1} 个交易日 · {fund ? '复权收盘' : '价格指数'}</small><small>{end[0]}{!recent && ' · 待更新'}</small></div>
      </> : <p>暂无有效指数日线</p>}
      {end && pts.length > 1 && <p>区间最高收盘 {number(high)}{fund ? ' 美元' : ' 点'}，期末距高点 {number((1-end[1]/high)*100)}%。</p>}

      <Details foldId="range"><summary>数据范围与时效 · {usable}/6 维可判断 · {items.length} 项指标{late.length > 0 && ' · '+late.length+' 项待更新'}</summary><p>{fund ? '图表采用站内 ' + fund + ' 美元复权收盘价，含分红再投资。估值和市场宽度看对应指数。' :
          (market === 'hk' ? '站内恒指日线' : '指数全景日线，2026-11-10 及以前为未独立核验的缓存') + '。指数回报不含股息。'}区间按实际收盘观测数计算。以 {day} 为准，日、周、月、季频观测分别超过 5、12、62、145 个自然日标为待更新。官方发布较慢的几项按实际发布间隔放宽，例如企业利润要等季末后约三个月。日期为观测期或行情日，月初日期可能代表整月。图表按观测顺序排列，实际间隔可能不等。只描述已知数据，不合成买卖评分。</p>
        {late.map(m => <p key={m.label}>{m.label} · {m.points.at(-1)?.[0]}</p>)}
      </Details>
    </div>
  </div>
}

export function Readings({ board, previous, archived, children }: { children?: React.ReactNode; board: Board; previous?: Board; archived?:boolean }) {
  const { day, readings } = board
  const [detail, setDetail] = useState<{kind:DetailKey; index?:number}>()
  const open = (kind:DetailKey, index?:number) => setDetail({kind,index})
  const { moves } = summarize(board)
  const links = topics(board.market)
  const [filter, setFilter] = useState<Tone>()
  const signals = readings.map(reading => ({ reading, ...signalOf(reading, board) }))
  const active = signals.some(s => s.tone === filter) ? filter : undefined
  const visible = active ? signals.filter(s => s.tone === active) : signals
  return <>
    <div className="idk-row idk-caption">
      <h2>从六个方面看</h2>
      <div className="idk-key" role="group" aria-label="按信号筛选观察维度">
        <button type="button" aria-pressed={!active} onClick={() => setFilter(undefined)}>全部 <b>{signals.length}</b></button>
        {(Object.keys(toneNames) as Tone[]).map(tone => {
          const count = signals.filter(s => s.tone === tone).length
          return <button type="button" key={tone} data-tone={tone} disabled={!count}
            aria-pressed={tone === active} onClick={() => setFilter(tone === active ? undefined : tone)}>
            <Signal tone={tone}/> <b>{count}</b>
          </button>
        })}
      </div>
    </div>
    <div className="idk-grid">{visible.map(({ reading: r, word, tone, metric: m, last }) => {
      const Icon = icons[r.id]
      const old = previous?.readings.find(x => x.id === r.id)?.metrics.find(item => item.label === m?.label)
      const oldPoint = old?.points.at(-1)
      const link = links[r.id]
      const rolling = board.market === 'qqq' && m?.label === '纳指100远期PE' ? r.metrics[0].points.at(-1) : undefined
      return <article key={r.id} className="idk-tile" data-tone={tone}>
        <button type="button" className="idk-topic" aria-haspopup="dialog" onClick={()=>open(r.id)} aria-label={'查看'+headings[r.id]+'详情'}>
        <span className="idk-row idk-tile-head"><b><Icon size={17} aria-hidden="true"/>{headings[r.id]}</b>
          <Signal tone={tone}>{word}</Signal></span>
        {m && last ? <>
          <span className="idk-label">{m.label}</span>
          <span className="idk-row"><strong>{number(last[1])}<small>{m.unit}</small></strong>{rolling && rolling[0] === last[0] ? <small>滚动 PE {number(rolling[1])} 倍</small> : <Line points={m.points.slice(-40)}/>}</span>
          <span className="idk-row idk-foot"><span>{old && oldPoint && old.label === m.label && old.unit === m.unit && oldPoint[0] < last[0] && !stale(m, day)
            ? '较上次保存 '+ signed(last[1]-oldPoint[1]) + (m.unit === '%' ? '个百分点' : m.unit) : deltaText(m, day)}</span>
          <time>{last[0]}</time></span>
        </> : <span className="idk-label">{r.observation}</span>}
        <span className="idk-question">{link.question}</span>
        <span className="idk-destination">位置与走势 ›</span>
        </button>
        <Link className="idk-evidence" to={link.to} aria-label={headings[r.id]+' · '+link.title}>{link.title} <ArrowUpRight size={14} aria-hidden="true"/></Link>
      </article>
    })}</div>
    {children}
    <MarketPulse board={board} open={open}/>
    <PlainFold id="desk-week-moves" title="本周变化" plain={moves.length ? `${moves.map(m => headings[m.id]).join('、')}，这 ${moves.length} 方面的数字有变化。` : '最近一周没有可比的变化。'}>
      {moves.length ? moves.map(({metric, id, index, diff}) => <button type="button" key={id} className="idk-change" aria-haspopup="dialog" onClick={()=>open(id,index)}>
        <span>{headings[id]}</span><b>{metric.label}</b><small>{diff.previous[0].slice(5)} → {metric.points.at(-1)?.[0].slice(5)}</small>
        <strong>{signed(diff.delta)}{diff.unit}</strong><ArrowUpRight size={15} aria-hidden="true"/>
      </button>) : <p>最近一周没有可比的变化记录。</p>}
      <small>每维选一项最近变化。日频数据对照 7 至 10 天前，周频对照相隔 5 至 10 天的上期。低频数据见各维度详情。</small>
    </PlainFold>
    {detail && <DimensionDetail initial={detail.kind} initialIndex={detail.index} board={board} archived={archived} close={()=>setDetail(undefined)}/>}
  </>
}
