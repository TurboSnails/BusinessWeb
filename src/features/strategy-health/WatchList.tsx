import { Link } from 'react-router-dom'
import type { Health } from './health'
import { LIMITS } from './alertTypes'
import { currentPair } from './reports'
import { plainOf } from './plain'

const magnitude=(v:number)=>Math.abs(v)<0.00005?'不足 0.01':(Math.abs(v)*100).toFixed(2)

export function WatchList({rows}:{rows:Health[]}) {
  const watching=rows.filter(r=>currentPair(r) && !r.warnings.length && (r.trailing || r.metrics?.drawdown.days))
  if (!watching.length) return null
  return <section className="shr-report" aria-label="还不用提醒的">
    <h3>还不用提醒的</h3>
    <p>比对照少赚 {LIMITS.behind*100} 个百分点、从最高点跌 {LIMITS.drawdown*100}%，或者连续 {LIMITS.days} 天没恢复，才会提醒。</p>
    {watching.map(r=>{
      const {drawdown,excess,trail}=r.metrics!
      return <div className="shr-watch" key={r.record.id}>
        <Link to={'?strategy='+encodeURIComponent(r.record.id)+'#health-'+encodeURIComponent(r.record.id)}>{plainOf(r.record).title} ↗</Link>
        {r.trailing && r.under && <span>比对照少 {magnitude(excess)} 个百分点 · {r.under.days} 天</span>}
        {drawdown.days>0 && <span>从最高点跌 {magnitude(drawdown.current)}% · {drawdown.days} 天</span>}
        <small>截至 {trail.at(-1)?.date}</small>
      </div>
    })}
  </section>
}
