import { Link } from 'react-router-dom'
import type { Health } from './health'
import { LIMITS } from './alertTypes'
import { currentPair } from './reports'

const magnitude=(v:number)=>Math.abs(v)<0.00005?'不足 0.01':(Math.abs(v)*100).toFixed(2)

export function WatchList({rows}:{rows:Health[]}) {
  const watching=rows.filter(r=>currentPair(r) && !r.warnings.length && (r.trailing || r.metrics?.drawdown.days))
  if (!watching.length) return null
  return <section className="shr-report" aria-label="尚未触发的观察项">
    <h3>尚未触发的观察项</h3>
    <p>落后达到 {LIMITS.behind*100} 个百分点、回撤达到 {LIMITS.drawdown*100}%，或任一状态持续满 {LIMITS.days} 天，才会触发表现预警。</p>
    {watching.map(r=>{
      const {drawdown,excess,trail}=r.metrics!
      return <div className="shr-watch" key={r.record.id}>
        <Link to={'?strategy='+encodeURIComponent(r.record.id)+'#health-'+encodeURIComponent(r.record.id)}>{r.record.name} ↗</Link>
        {r.trailing && r.under && <span>落后 {magnitude(excess)} 个百分点 · {r.under.days} 天</span>}
        {drawdown.days>0 && <span>回撤 {magnitude(drawdown.current)}% · {drawdown.days} 天</span>}
        <small>截至 {trail.at(-1)?.date}</small>
      </div>
    })}
  </section>
}
