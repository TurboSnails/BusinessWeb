import React, { useEffect, useMemo, useState } from 'react'
import { type EarningsCalendarItem, fetchEarningsCalendar } from '../../../services/api'
import { CalendarDays, CheckCircle2, Circle, ClipboardCheck, ExternalLink, RefreshCw, Thermometer } from 'lucide-react'
import { type Tone, dayDiff } from '../planFormat'
import { Card, Note, Pill, grid, useExampleState } from './planUi'
import { CALENDAR, FOCUS, MONTHLY_TASKS, YEAR_END_TASKS } from '../plan2026Data'

export const CalendarTab: React.FC<{ today: Date }> = ({ today }) => {
  const [checked, setChecked] = useExampleState<Record<string, boolean>>('checks', {})
  const [all, setAll] = useState(false)
  const events = CALENDAR.map(e => ({ ...e, diff: dayDiff(new Date(e.date + 'T00:00:00'), today) }))
  const upcoming = events.filter(e => e.diff >= 0)
  const [days, setDays] = useState<7 | 14>(7)
  const [earnings, setEarnings] = useState<EarningsCalendarItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const ym = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const toggle = (id: string) => setChecked(p => ({ ...p, [id]: !p[id] }))

  const load = (d: number) => {
    setLoading(true)
    setError('')
    fetchEarningsCalendar(d)
      .then(setEarnings)
      .catch(() => {
        setEarnings([])
        setError('财报数据获取失败，可稍后重试或直接打开 TradingView。')
      })
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    load(days)
  }, [days])

  const sorted = useMemo(
    () =>
      [...earnings].sort((a, b) => {
        const fa = FOCUS.has(a.symbol) ? 0 : 1
        const fb = FOCUS.has(b.symbol) ? 0 : 1
        return a.date === b.date ? fa - fb : a.date.localeCompare(b.date)
      }),
    [earnings]
  )

  const progress = (prefix: string, count: number) => {
    const done = Object.keys(checked).filter(id => checked[id] && id.startsWith(prefix)).length
    return <Pill tone={done === count ? 'green' : 'blue'}>已完成 {done} / {count}</Pill>
  }
  const task = (id: string, text: string) => (
    <li key={id}>
      <button type="button" role="checkbox" aria-checked={!!checked[id]} className={checked[id] ? 'plan-task is-done' : 'plan-task'} onClick={() => toggle(id)}>
        {checked[id] ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
        <span>{text}</span>
      </button>
    </li>
  )

  return (
    <div className="ui-stack ui-stack--lg">
      <Card title="2026 年第四季度至 2027 年初" icon={<CalendarDays size={18} />} right={
        <div className="annual-filters" role="group" aria-label="筛选事件">
          <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>待办与预告 {upcoming.length}</button>
          <button type="button" aria-pressed={all} onClick={() => setAll(true)}>全部 {events.length}</button>
        </div>
      }>
        {!all && !upcoming.length && <p role="status">这期日历已结束，可切换到「全部」查看历史安排。</p>}
        <div className="plan-timeline">
          <div className="plan-timeline__line" />
          {(all ? events : upcoming).map(e => {
            const diff = e.diff
            const past = diff < 0
            const soon = diff >= 0 && diff <= 14
            const tone: Tone = past ? 'gray' : soon ? 'yellow' : e.region === '个人' ? 'green' : 'blue'
            return (
              <div key={e.date + e.label} className={past ? 'plan-event is-past' : 'plan-event'}>
                <span className={`plan-event__dot plan-tone-bg is-${tone}`} aria-hidden="true" />
                <div className="ui-cluster">
                  <span className="plan-strong plan-num">{e.date}{e.firm ? '' : ' 约'}</span>
                  <span className="plan-strong">{e.label}</span>
                  <Pill tone={e.region === '个人' ? 'green' : e.region === '中国' ? 'yellow' : 'blue'}>{e.region}</Pill>
                  {soon && <Pill tone="yellow">{diff === 0 ? '今天' : `${diff} 天后`}</Pill>}
                </div>
                <div className="plan-small plan-muted">{e.detail}</div>
                {e.checkedAt && e.source && <div className="plan-small plan-muted">核验 {e.checkedAt} · <a href={e.source} target="_blank" rel="noreferrer">官方来源</a></div>}
              </div>
            )
          })}
        </div>
        <Note tone="gray">BLS、FOMC 与美国选举日期于 2026-10-13 查官方来源核验；核验日不代表事件已经发生。标「约」的是估算，尚未获得本轮官方确认；具体公司财报仍以各公司公告为准。</Note>
      </Card>

      <div className={grid(320)}>
        <Card title={`本月例行（${ym}）`} icon={<ClipboardCheck size={18} />} accent="var(--system-blue)" right={progress(`m-${ym}-`, MONTHLY_TASKS.length)}>
          <ul className="plan-list">
            {MONTHLY_TASKS.map((t, i) => task(`m-${ym}-${i}`, t))}
          </ul>
        </Card>
        <Card title={`${today.getFullYear()} 年末例行`} icon={<ClipboardCheck size={18} />} accent="var(--system-green)" right={progress(`y-${today.getFullYear()}-`, YEAR_END_TASKS.length)}>
          <ul className="plan-list">
            {YEAR_END_TASKS.map((t, i) => task(`y-${today.getFullYear()}-${i}`, t))}
          </ul>
        </Card>
      </div>

      <Card
        title="未来财报（美股，实时）"
        icon={<Thermometer size={18} />}
        right={
          <div className="ui-cluster">
            {([7, 14] as const).map(d => (
              <button type="button" key={d} className={days === d ? 'tool-btn tool-btn--primary' : 'tool-btn'} aria-pressed={days === d} onClick={() => setDays(d)}>未来{d}天</button>
            ))}
            <button className="tool-btn" onClick={() => load(days)} disabled={loading}>
              <RefreshCw size={14} /> 刷新
            </button>
            <a href="https://www.tradingview.com/markets/earnings/" target="_blank" rel="noopener noreferrer" className="tool-btn">
              <ExternalLink size={14} /> TradingView
            </a>
          </div>
        }
      >
        {loading ? (
          <div className="plan-empty">正在同步…</div>
        ) : error ? (
          <Note tone="red">{error}</Note>
        ) : sorted.length === 0 ? (
          <div className="plan-empty">该时间段没有数据</div>
        ) : (
          <div className="ui-table-wrap plan-table-wrap plan-table-wrap--scroll">
            <table className="ui-table plan-table">
              <thead>
                <tr>
                  {['日期', '时段', '代码', '公司', '市值', 'EPS 预期', '营收预期'].map(h => <th key={h}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {sorted.map(e => (
                  <tr key={e.symbol + e.date} className={FOCUS.has(e.symbol) ? 'plan-focus-row' : undefined}>
                    <td className="plan-nowrap">{e.date}</td>
                    <td>{e.time || '—'}</td>
                    <td className="plan-strong">{e.symbol}</td>
                    <td>{e.name}</td>
                    <td>{e.marketCap || '—'}</td>
                    <td>{e.epsEstimate || '—'}</td>
                    <td>{e.revenueEstimate || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="plan-mt">
          <Note tone="gray">蓝色高亮为大型科技与大行。看财报只为更新持仓的经营依据与上面的信号，不为“赌财报”。</Note>
        </div>
      </Card>
    </div>
  )
}
