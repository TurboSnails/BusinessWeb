import { useState } from 'react'
import { beijingParts } from '../format'
import type { HotEntry } from '../types'

export function HotBoard({ hot }: { hot: { day: HotEntry[]; week: HotEntry[] } }): JSX.Element {
  const [period, setPeriod] = useState<'day' | 'week'>('day')
  const [expanded, setExpanded] = useState(false)
  const entries = hot[period]
  return <section className={expanded ? 'fn-hot is-expanded' : 'fn-hot'} aria-labelledby="fn-hot-title">
    <div className="fn-hot__head">
      <h2 id="fn-hot-title">华尔街见闻热榜</h2>
      <div className="fn-hot__tabs" role="group" aria-label="热榜周期">
        <button type="button" aria-pressed={period === 'day'} onClick={() => setPeriod('day')}>日榜</button>
        <button type="button" aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>周榜</button>
      </div>
    </div>
    <p className="fn-hot__note">原样保留源站名次，与本站筛选无关</p>
    {entries.length ? <ol className="fn-hot__list">
      {entries.map(entry => <li key={`${period}-${entry.rank}`}>
        <span className={entry.rank <= 3 ? 'fn-hot__rank is-top' : 'fn-hot__rank'}>{entry.rank}</span>
        <div className="fn-hot__body">
          <a href={entry.url} target="_blank" rel="noreferrer">{entry.title}</a>
          <time dateTime={entry.publishedAt}>{beijingParts(entry.publishedAt).dateTime}</time>
        </div>
      </li>)}
    </ol> : <p className="fn-hot__empty">本次热榜没有可显示的条目。</p>}
    {entries.length > 5 && <button type="button" className="fn-hot__toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {expanded ? '只看前 5 名' : `看全部 ${entries.length} 条`}
    </button>}
  </section>
}
