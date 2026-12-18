import { useState } from 'react'
import { beijingParts } from '../format'
import type { HotEntry } from '../types'

export function HotBoard({ hot }: { hot: { day: HotEntry[]; week: HotEntry[] } }): JSX.Element {
  const [period, setPeriod] = useState<'day' | 'week'>('day')
  const entries = hot[period]
  return <section className="fn-section fn-hot" aria-labelledby="fn-hot-title">
    <div className="fn-section__head">
      <div>
        <h2 id="fn-hot-title">华尔街见闻热榜</h2>
        <p>原样保留源站名次，与上方本站选择无关</p>
      </div>
      <div className="fn-hot__tabs" role="group" aria-label="热榜周期">
        <button type="button" aria-pressed={period === 'day'} onClick={() => setPeriod('day')}>日榜</button>
        <button type="button" aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>周榜</button>
      </div>
    </div>
    {entries.length ? <ol className="fn-hot__list">
      {entries.map(entry => <li key={`${period}-${entry.rank}`}>
        <span className="fn-hot__rank">{entry.rank}</span>
        <a href={entry.url} target="_blank" rel="noreferrer">{entry.title}</a>
        <time dateTime={entry.publishedAt}>{beijingParts(entry.publishedAt).monthDay}</time>
      </li>)}
    </ol> : <p className="fn-hot__empty">本次热榜没有可显示的条目。</p>}
  </section>
}
