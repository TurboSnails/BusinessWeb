import React, { useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock } from 'lucide-react'
import { earningsSoon, earningsSoonText } from '../features/candidates/earningsSoon'
import type { CandidateItem } from '../features/candidates/validation'
import { staleDays, type EarningsCalendar } from '../features/earnings/model'
import '../styles/candidates.css'

/** 候选池「财报临近」：池里未来 days 天内有财报的公司（按各交易所当地日）；默认无条目不渲染；有 onClearFilter 时即使为空也显示筛选状态与取消 */
export default function EarningsSoonList({ items, cal, now, days = 14, loading = false, onClearFilter }: {
  items: CandidateItem[]; cal: EarningsCalendar | null; now?: Date; days?: number
  /** 日历仍在请求时为 true；直达筛选下不把未知当成 0 家 */
  loading?: boolean
  /** 有值时表示 URL 直达的短窗口筛选，显示可见状态与取消（空列表也保留） */
  onClearFilter?: () => void
}): JSX.Element | null {
  const clock = useMemo(() => now ?? new Date(), [now])
  const filtered = onClearFilter != null
  const stale = filtered && cal ? staleDays(cal.generatedAt, clock) : null
  const ready = !!cal && (!filtered || (!loading && stale == null && Number.isFinite(Date.parse(cal.generatedAt))))
  const soon = useMemo(() => (ready && cal ? earningsSoon(items, cal.items, clock, days) : []), [ready, items, cal, clock, days])
  const ref = useRef<HTMLElement>(null)

  // 直达筛选：滚到列表，scroll-margin 躲开粘性顶栏
  useEffect(() => {
    if (!filtered) return
    ref.current?.scrollIntoView?.({ block: 'start' })
  }, [filtered])

  if (!filtered && !soon.length) return null

  const countLabel = ready ? ` · ${soon.length}` : ''
  const body = loading
    ? <p className="cand-earnings-foot" role="status">正在读取财报日历…</p>
    : !cal || (filtered && !Number.isFinite(Date.parse(cal.generatedAt)))
      ? <p className="cand-earnings-foot" role="status">财报日历未能读取，暂不列临近。</p>
      : stale != null
        ? <p className="cand-earnings-foot" role="status">财报日历已过期（{stale} 天未更新），暂不列临近。</p>
        : soon.length > 0
          ? (
            <ul>
              {soon.map(e => (
                <li key={`${e.market}:${e.code}`}>
                  <Link to={`/research-notes/${e.market}/${encodeURIComponent(e.code)}`} className="rn-link">{e.name} {e.code}</Link>
                  <span>{earningsSoonText(e)}</span>
                </li>
              ))}
            </ul>
          )
          : <p className="cand-earnings-foot" role="status">这 {days} 天内没有临近财报。</p>

  return (
    <section
      ref={ref}
      className="cand-earnings"
      aria-label="财报临近"
    >
      <h3>
        <CalendarClock size={14} aria-hidden="true" /> 财报临近{countLabel}
        <small>未来 {days} 天</small>
        {filtered && (
          <small className="ui-cluster" role="status">
            已筛未来 {days} 天
            <button type="button" className="tool-btn" onClick={onClearFilter}>取消</button>
          </small>
        )}
      </h3>
      {body}
      <p className="cand-earnings-foot">日期来自<Link to="/earnings" className="rn-link">财报日历</Link>{cal && ready ? `（生成于 ${cal.generatedAt.slice(0, 10)}）` : ''}。</p>
    </section>
  )
}
