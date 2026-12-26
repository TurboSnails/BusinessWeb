import React, { useCallback, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { Callout, LoadError, Page, Segmented } from '../components/ui'
import { beijingParts, dayHeading, shortDay } from '../features/finance-news/format'
import {
  REGION_LABEL, aheadLine, filterFromSearch, filterToSearch, groupDays, splitNear, surprise, topAhead, withUnit,
  type LevelId, type MacroFilter, type MacroItem, type RegionId, type ViewId,
} from '../features/macro-calendar/model'
import { useMacroCalendar } from '../features/macro-calendar/useMacroCalendar'
import '../features/macro-calendar/macroCalendar.css'

const VIEWS: Array<{ id: ViewId; label: string }> = [{ id: 'upcoming', label: '接下来' }, { id: 'released', label: '已公布' }]
const LEVELS: Array<{ id: LevelId; label: string }> = [{ id: 'key', label: '只看重要' }, { id: 'all', label: '全部条目' }]
const REGIONS: Array<{ id: RegionId | 'all'; label: string }> = [
  { id: 'all', label: '全部地区' }, ...(['us', 'cn', 'hk', 'eu', 'uk', 'jp', 'other'] as RegionId[]).map(id => ({ id, label: REGION_LABEL[id] })),
]
const SURPRISE_LABEL = { above: '高于预期', below: '低于预期', inline: '符合预期' } as const

function relativeDay(day: string, today: string): string | null {
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  return diff === 0 ? '今天' : diff === 1 ? '明天' : diff === -1 ? '昨天' : null
}

function Row({ item }: { item: MacroItem }): JSX.Element {
  const tag = surprise(item)
  const title = item.url
    ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
    : <span>{item.title}</span>
  return <li className={`mc-row${item.importance >= 3 ? ' mc-row--key' : ''}`}>
    <span className="mc-time">{item.timeKnown ? beijingParts(item.at).time : '待定'}</span>
    <div className="mc-main">
      <p className="mc-title">
        <span className="mc-country">{item.country}</span>
        {title}
        <span className="mc-stars" role="img" aria-label={`重要程度 ${item.importance} 星（满分 4 星）`}>{'★'.repeat(item.importance)}</span>
        {item.kind === 'event' && <span className="mc-kind">宏观事件</span>}
      </p>
      {item.note && <p className="mc-note">{item.note}</p>}
      {item.kind === 'data' && <dl className="mc-values">
        <div className={item.actual ? 'mc-values__actual' : undefined}><dt>公布</dt><dd>{withUnit(item.actual, item.unit)}</dd></div>
        <div><dt>预期</dt><dd>{withUnit(item.forecast, item.unit)}</dd></div>
        <div><dt>前值</dt><dd>{withUnit(item.revised ?? item.previous, item.unit)}{item.revised && <span className="mc-revised">（修正，原 {withUnit(item.previous, item.unit)}）</span>}</dd></div>
        {tag && <div className="mc-surprise"><dt className="visually-hidden">与预期相比</dt><dd>{SURPRISE_LABEL[tag]}</dd></div>}
      </dl>}
    </div>
  </li>
}

function Day({ group, today }: { group: { day: string; items: MacroItem[] }; today: string }): JSX.Element {
  const rel = relativeDay(group.day, today)
  return <section className="mc-day" aria-labelledby={`mc-${group.day}`}>
    <h2 id={`mc-${group.day}`}>{dayHeading(group.day)}{rel && <span className="mc-day__rel">{rel}</span>}<span className="mc-day__count">{group.items.length} 项</span></h2>
    <ol className="mc-list">{group.items.map(item => <Row key={item.id} item={item} />)}</ol>
  </section>
}

export default function MacroCalendar(): JSX.Element {
  const { state, retry } = useMacroCalendar()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = useMemo(() => filterFromSearch(searchParams), [searchParams])
  const update = useCallback((next: Partial<MacroFilter>) => {
    setSearchParams(current => filterToSearch({ ...filterFromSearch(current), ...next }), { replace: true })
  }, [setSearchParams])

  const calendar = state.status === 'ready' ? state.calendar : null
  const today = beijingParts(new Date().toISOString()).day
  const days = useMemo(() => calendar ? groupDays(calendar.items, filter, today) : [], [calendar, filter, today])
  const { near, far } = splitNear(days, today)
  const ahead = calendar ? topAhead(calendar.items, today) : []
  const lastManual = calendar?.items.filter(item => item.manual).map(item => item.day).sort().at(-1)
  const staleHours = calendar ? Math.floor((Date.now() - Date.parse(calendar.fetchedAt)) / 3_600_000) : 0

  return <Page className="mc-page">
    <header className="mc-hero">
      <h1>宏观数据日历</h1>
      <p className="mc-hero__intro">主要经济体的经济数据公布，以及央行议息、统计发布会这类宏观事件。时间都是北京时间。公布值以官方发布为准，不构成投资建议。</p>
      {calendar && <div className="mc-hero__meta">
        <span>数据日程 {calendar.window.from} 至 {calendar.window.to}{lastManual && lastManual > calendar.window.to && ` · 央行日程至 ${lastManual}`} · 每天更新两次 · 最近更新 {beijingParts(calendar.fetchedAt).dateTime} · 来源华尔街见闻</span>
        <nav className="mc-hero__links" aria-label="其他事件入口">
          <Link to="/earnings">财报日历 →</Link>
          <Link to="/invest/news">财经热点 →</Link>
        </nav>
      </div>}
    </header>

    {state.status === 'loading' && <p className="mc-status" role="status">正在读取宏观日历…</p>}
    {state.status === 'error' && <LoadError reason="宏观日历暂时取不到，请稍后重试。" onRetry={retry} />}
    {calendar && <>
      {(staleHours > 26 || calendar.status === 'partial') && <div className="mc-notices">
        {staleHours > 26 && <Callout tone="warn"><p>日历已有 {staleHours} 小时没有更新，最新公布值可能还没进来。</p></Callout>}
        {calendar.status === 'partial' && <Callout tone="warn"><p>本次有部分日期没取到，这几天沿用上次的数据。</p></Callout>}
      </div>}
      {ahead.length > 0 && <PlainCard testId="mc-ahead" title={`接下来最要紧的 ${ahead.length} 件事`}
        action="不用提前买卖。那天要是大涨大跌，先看是不是因为这些。"
        rows={ahead.map(item => ({ id: item.id, label: shortDay(item.day), word: aheadLine(item), tone: 'mid' as const }))} />}
      <div className="mc-controls">
        <Segmented label="时间" items={VIEWS} value={filter.view} onChange={view => update({ view })} />
        <Segmented label="重要程度" items={LEVELS} value={filter.level} onChange={level => update({ level })} />
        <Segmented label="地区" items={REGIONS} value={filter.region} onChange={region => update({ region })} />
      </div>
      <details className="mc-legend"><summary>星星和「待定」是什么意思</summary><p>「只看重要」= 源站标三星及以上的数据和宏观事件（央行、政策、休市等），满分四星。时间「待定」表示源站只给了日期。美联储、欧洲央行议息按官网日程手动补录，源站录入后以源站为准；人民银行没有事先公布的议息日，看每月 20 日的 LPR。</p></details>
      {days.length === 0
        ? <p className="mc-empty">这个筛选下没有{filter.view === 'upcoming' ? '接下来要公布的' : '最近公布的'}数据。<button type="button" className="mc-text-button" onClick={() => setSearchParams(new URLSearchParams(), { replace: true })}>清除筛选</button></p>
        : <>
          {near.map(group => <Day key={group.day} group={group} today={today} />)}
          {far.length > 0 && <PlainFold id="mc-later" title={filter.view === 'upcoming' ? '再往后的' : '更早公布的'}
            plain={`${shortDay(far[0].day)}到 ${shortDay(far.at(-1)!.day)}，还有 ${far.reduce((n, g) => n + g.items.length, 0)} 项。`}>
            {far.map(group => <Day key={group.day} group={group} today={today} />)}
          </PlainFold>}
        </>}
      <footer className="mc-footer">数据由华尔街见闻财经日历整理，预期值是市场一致预期，公布后可能修正。高于或低于预期只比较数字大小，不代表利好或利空。</footer>
    </>}
  </Page>
}
