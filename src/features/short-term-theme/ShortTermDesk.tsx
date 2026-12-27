// 投资分类和独立页面共用同一份策略排名。
import StrategyRanking from './StrategyRanking'
import { Link } from 'react-router-dom'
import { iceState, SCANS, STRATEGIES } from './model'
import { SCAN_UI, UI, useReading } from './useReading'
import '../../styles/short-term-theme.css'

const PAGE = '/invest/short-term-theme'

export default function ShortTermDesk(): JSX.Element {
  const { result, error, retry } = useReading()
  const r = result?.data
  const leader = r?.leaders.find(l => l.rank === 2)
  return (
    <div className="st-desk">
      <StrategyRanking />
      {r ? <>
        <div className="st-stats">
          <div><span>短线情绪分（0–100）</span><strong>{r.composite ? `${r.composite.score.toFixed(0)} · ${r.composite.stage}` : '—'}</strong><small>{r.composite ? `${r.composite.asOf} 收盘，越高越热` : '天数还不够'}</small></div>
          <div><span>是不是冰点</span><strong>{iceState(r.mood)}</strong><small>{r.mood.lastIceDate ? `上一个冰点 ${r.mood.lastIceDate}` : '记录期内没有冰点'}</small></div>
          <div><span>上上个龙头</span><strong>{leader?.name ?? '—'}</strong><small>{leader ? `最高 ${leader.peak} 板，${leader.peakDate} 见顶` : '记录期内不够两个'}</small></div>
          <div><span>最近 10 天新启动的行业</span><strong>{r.newThemes.length} 个</strong><small>{r.newThemes.slice(0, 3).map(t => t.industry).join('、') || '没有'}</small></div>
        </div>
        <p className="st-note"><Link to={PAGE + '#st-today'}>看今天的完整读数</Link>，<Link to={PAGE + '#st-mood'}>看情绪分怎么来的</Link>。这个分只描述今天有多热，不预测明天。</p>
      </> : error ? <p className="st-pending" role="alert">今天的读数没载入（{error}）。<button type="button" className="rf-btn" onClick={retry}>重试</button></p>
        : <p className="st-pending" role="status">读取今天的读数…</p>}
      <h3 className="rf-h2">早期七条打法</h3>
      {UI?.summary && <p className="st-lead">{UI.summary}</p>}
      <ul className="st-verdicts">
        {STRATEGIES.map(s => <li key={s.id}>
          <Link to={`${PAGE}#st-${s.id}`}>{s.title}</Link>
          <span className="st-verdict">{UI?.strategies.find(x => x.id === s.id)?.verdict ?? '待算'}</span>
        </li>)}
      </ul>
      <h3 className="rf-h2">第二批三条</h3>
      {SCAN_UI?.summary && <p className="st-lead">{SCAN_UI.summary}</p>}
      <ul className="st-verdicts">
        {SCANS.map(s => <li key={s.id}>
          <Link to={`${PAGE}#st-${s.id}`}>{s.title}</Link>
          <span className="st-verdict">{SCAN_UI?.strategies.find(x => x.id === s.id)?.verdict ?? '待算'}</span>
        </li>)}
      </ul>
    </div>
  )
}
