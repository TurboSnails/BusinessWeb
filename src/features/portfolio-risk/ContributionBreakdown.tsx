import type { ReplayResult } from './replay'
import { pct } from './summary'
import type { VolatilityResult } from './volatility'
import './contribution.css'

const sign = (x:number) => Math.abs(x)<1e-10 ? '' : x<0?'−':'+'
const magnitude = (x:number) => pct(Math.abs(x)).replace('%',' 个百分点')
const points = (x:number) => sign(x)+magnitude(x)
const code = (key:string) => key.slice(key.indexOf(':')+1)
const label = (key:string) => code(key)+' · '+key.split(':')[0]

function Bars({value,weight,min,max}:{value:number;weight?:number;min:number;max:number}) {
  const scale = max===min ? 0 : 100/(max-min)
  const zero = -min*scale
  return <svg className="pr-rc-bars" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
    {weight!==undefined && <rect x={zero} y="2" width={weight*scale} height="5" fill="var(--pr-cash)"/>}
    <rect x={zero+Math.min(0,value)*scale} y={weight===undefined?5:10} width={Math.abs(value)*scale}
      height={weight===undefined?10:8} fill={(weight===undefined?value<0:value>0)?'var(--pr-red)':'var(--accent)'}/>
    <line x1={zero} x2={zero} y1="0" y2="20" stroke="currentColor" opacity=".55" vectorEffect="non-scaling-stroke"/>
  </svg>
}

export function VolatilityParts({vol}:{vol:VolatilityResult}) {
  const rows = vol.rows.flatMap(r=>r.share===null || r.contribution===null || r.own===null ? [] :
    [{...r, share:r.share, contribution:r.contribution, own:r.own}]).sort((a,b)=>b.share-a.share)
  const top = rows[0]
  if (!top) return <p>组合波动接近零，无法可靠分解占比。</p>
  const excess = rows.reduce((a,b)=>a.share-a.weight >= b.share-b.weight ? a : b)
  const min = Math.min(0,rows[rows.length-1].share)
  const max = Math.max(top.share,...rows.map(r=>r.weight))
  return <>
    <p className="pr-finding"><b>{label(top.key)}</b> 的波动贡献最大，占总资产 {pct(top.weight)}，占本次估算波动的 <b>{pct(top.share)}</b>。
      {vol.unknown===0 && excess!==top && excess.share-excess.weight>=0.01 && <>
        <b>{label(excess.key)}</b> 的波动占比较资产权重高 {magnitude(excess.share-excess.weight)}，超出幅度最大。
      </>}
    </p>
    <div className="pr-rc-list">
      <small>上条为资产权重，下条为波动占比。负值表示抵消波动，其他持仓的占比可超过 100%。</small>
      {rows.map(r=><div className="pr-rc-row" key={r.key}>
        <div><b>{label(r.key)}</b><small>自身波动 {pct(r.own)}</small></div>
        <Bars min={min} max={max} weight={r.weight} value={r.share}/>
        <div><small>权重 {pct(r.weight)}</small><b>波动占比 {r.share<0?'−':''}{pct(Math.abs(r.share))}</b></div>
        <strong data-tone={r.contribution>0?"risk":"known"}>{points(r.contribution)}</strong>
      </div>)}
      <div className="pr-meta"><b>年化波动贡献合计</b><b>{points(vol.annual!)}</b></div>
    </div>
  </>
}

export function DrawdownParts({result}:{result:ReplayResult}) {
  const d = result.drawdownDetail
  if (!d || result.drawdown===null) return null
  const min = Math.min(0,...d.parts.map(p=>p.contribution))
  const max = Math.max(0,...d.parts.map(p=>p.contribution))
  return <div className="pr-rc-list">
    <p className="pr-finding">组合高点 <time>{d.peak}</time> 至低点 <time>{d.trough}</time>，拖累最大的是 <b>{label(d.parts[0].key)}</b>。</p>
    <small>按组合的同一段峰谷计算。负值加深回撤，正值抵消跌幅。分母为组合峰值净值。</small>
    {d.parts.map(p=><div key={p.key} className="pr-rc-row pr-rc-loss">
      <b>{label(p.key)}</b><Bars min={min} max={max} value={p.contribution}/>
      <strong data-tone={p.contribution<0?"risk":"known"}>{points(p.contribution)}</strong>
    </div>)}
    <div className="pr-meta"><b>回撤贡献合计</b><b>{points(result.drawdown)}</b></div>
  </div>
}
