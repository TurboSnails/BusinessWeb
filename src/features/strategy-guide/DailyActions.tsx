import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, RefreshCw } from 'lucide-react'
import { localParts, MARKETS } from '../../../scripts/lib/trading-calendar.mjs'
import { useStrategyActions } from './useStrategyActions'
import { useDomesticProgress } from '../investment-plan/domesticProgress'
import { dailyRecommendations, needsUpdate, sources, type Recommendation } from './daily'
import './daily.css'

const sourceLabels: Record<keyof typeof sources, string> = {
  strategy: '月度档位', macro: '宏观读数', refill: '回补记录', cbond: '双低前推', broad: '四宽基', dividend: '红利低波',
  hk: '港股高股息', bonds: '可转债估值', premium: '跨境基金', theme: '短线主题', breadth: '市场情绪', issuance: '转债发行日历',
}

function Action({ item }: { item: Recommendation }) {
  const label = item.availability === 'scheduled' ? '待公布' : item.state
  return <details className="da-item" data-gap={needsUpdate(item) || undefined} data-state={label}>
    <summary>
      <span className="da-state">{label}</span>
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
  const readings = useStrategyActions(enabled, !compact)
  return <ActionPanel readings={readings} compact={compact} />
}

export function ActionPanel({readings, compact = false}: {readings: ReturnType<typeof useStrategyActions>; compact?: boolean}) {
  const { held, bought } = useDomesticProgress()
  const { snapshot, updating, refresh, now, forward } = readings
  const [showAll, setAll] = useState(!compact)
  const panel = useRef<HTMLElement>(null)
  const [locate, setLocate] = useState(0)
  useEffect(() => {
    if (!locate) return
    const first = panel.current?.querySelector<HTMLDetailsElement>('details[data-gap]')
    if (!first) return
    first.open = true
    first.querySelector('summary')?.focus()
    first.scrollIntoView?.({ block: 'center' })
  }, [locate])
  const clock = snapshot && localParts(snapshot.checked, MARKETS.cn.tz)
  const list = snapshot && dailyRecommendations(snapshot.data, now, held, bought.includes('cbond'), forward, {
    rows: readings.registry.data?.rows ?? [],
    issue: updating ? '正在核对研究登记和市场数据' : readings.registryIssue,
  })
  const missing = snapshot ? (Object.keys(sources) as (keyof typeof sources)[])
    .filter(key => snapshot.data[key] == null).map(key => sourceLabels[key]) : []
  const gaps = list ? [...list.long, ...list.short].filter(needsUpdate) : []
  const visible = (rows: Recommendation[]) => showAll ? rows
    : [...rows].sort((a, b) => Number(!!b.priority) - Number(!!a.priority)).slice(0, 3)
  return <section ref={panel} className="rf-panel da-panel" id="daily-actions" aria-label="策略行动清单">
    <header className="da-bar">
      <h2 className="rf-h2">策略行动清单</h2>
      <div>
        <span className="rf-sub">{updating ? '正在核对市场数据…' : clock && `北京 ${clock.date.slice(5)} ${clock.time} 检查`}</span>
        <button type="button" className="rf-link" disabled={updating} onClick={refresh} aria-label="刷新策略信号"><RefreshCw size={15} aria-hidden="true" />刷新</button>
      </div>
    </header>
    {(missing.length > 0 || gaps.length > 0) && <div className="da-gaps">
      <span role="status">{[
        missing.length ? `${missing.length} 个数据源未获取（${missing.slice(0, 2).join('、')}${missing.length > 2 ? '等' : ''}）` : '',
        gaps.length ? `${gaps.length} 项策略资料待更新` : '',
      ].filter(Boolean).join(' · ')}</span>
      {gaps.length > 0 && <button type="button" className="rf-link" onClick={() => {
        setAll(true)
        setLocate(n => n + 1)
      }}>查看待更新项</button>}
    </div>}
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
      {!compact && <Link className="rf-link" to="/invest/strategy-health">策略健康记录</Link>}
      {!compact && <Link className="rf-link" to="/invest/decision-quality">复查我的判断</Link>}
      {compact && <Link className="rf-link" to="/invest/strategies">策略与历史证据 <ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </footer>
  </section>
}
