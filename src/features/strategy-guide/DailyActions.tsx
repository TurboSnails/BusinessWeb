import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, RefreshCw } from 'lucide-react'
import { localParts, MARKETS } from '../../../scripts/lib/trading-calendar.mjs'
import { loadDataJson } from '../../utils/dataJson'
import { useMinuteClock } from '../../utils/useMinuteClock'
import { useDomesticProgress } from '../investment-plan/domesticProgress'
import { dailyRecommendations, sources, type Recommendation, type Snapshots } from './daily'
import './daily.css'

const interval = 15 * 60_000

function useSnapshots(enabled: boolean) {
  const [snapshot, setSnapshot] = useState<{ data: Snapshots; checked: Date }>()
  const [updating, setUpdating] = useState(true)
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    let busy = false
    let checked = 0
    async function update() {
      if (busy) return
      busy = true
      setUpdating(true)
      const entries = await Promise.all(Object.entries(sources).map(async ([key, path]) => {
        const file = await loadDataJson(path + '.json', { timeoutMs: 12000, fresh: true }).catch(() => null)
        return [key, file] as const
      }))
      if (!active) return
      checked = Date.now()
      setSnapshot({ data: Object.fromEntries(entries), checked: new Date(checked) })
      setUpdating(false)
      busy = false
    }
    const resume = () => {
      if (!document.hidden && Date.now() - checked >= interval) void update()
    }
    void update()
    const timer = window.setInterval(resume, 60_000)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
    }
  }, [attempt, enabled])
  return { snapshot, updating, refresh: () => refresh(n => n + 1) }
}

function Action({ item }: { item: Recommendation }) {
  return <details className="da-item" data-state={item.state}>
    <summary>
      <span className="da-state">{item.state}</span>
      <span className="da-copy">
        <span className="da-name"><b>{item.title}</b>{item.date && <time dateTime={item.date}>{item.date}</time>}</span>
        <span>{item.action}</span>
      </span>
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <div className="da-why">
      <p>{item.why}</p>
      {item.lines?.map(line => <p key={line}>{line}</p>)}
      <Link className="rf-link" to={item.path}>{item.rule} <ArrowUpRight size={14} aria-hidden="true" /></Link>
    </div>
  </details>
}

export function DailyActions({ compact = false, enabled = true }: { compact?: boolean; enabled?: boolean }) {
  const now = useMinuteClock()
  const { held, bought } = useDomesticProgress()
  const { snapshot, updating, refresh } = useSnapshots(enabled)
  const [showAll, setAll] = useState(!compact)
  const clock = snapshot && localParts(snapshot.checked, MARKETS.cn.tz)
  const list = snapshot && dailyRecommendations(snapshot.data, now, held, bought.includes('cbond'))
  const visible = (rows: Recommendation[]) => showAll ? rows
    : [...rows].sort((a, b) => Number(!!b.priority) - Number(!!a.priority)).slice(0, 3)
  return <section className="rf-panel da-panel" id="daily-actions" aria-label="策略行动清单">
    <header className="da-bar">
      <h2 className="rf-h2">策略行动清单</h2>
      <div>
        <span className="rf-sub">{updating ? '正在核对市场数据…' : clock && `北京 ${clock.date.slice(5)} ${clock.time} 核对`}</span>
        <button type="button" className="rf-link" disabled={updating} onClick={refresh} aria-label="刷新策略信号"><RefreshCw size={15} aria-hidden="true" />刷新</button>
      </div>
    </header>
    {list && <div className="da-pair">
      {([['长线配置', list.long], ['短线与现金管理', list.short]] as const).map(([title, rows]) =>
        <section key={title} aria-label={title}>
          <h3>{title}<span>{rows.length}</span></h3>
          {visible(rows).map(item => <Action key={item.title} item={item} />)}
        </section>)}
    </div>}
    <footer>
      {compact && list && <button type="button" className="rf-link" aria-expanded={showAll} onClick={() => setAll(!showAll)}>
        {showAll ? '只看重点' : `展开全部 ${list.long.length + list.short.length} 项`}
      </button>}
      <span className="rf-sub">按各市场数据日更新 · 展开看依据 · 模拟项仅供观察</span>
      {compact && <Link className="rf-link" to="/invest/strategies">策略与历史证据 <ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </footer>
  </section>
}
