import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { rankThemeEvents } from './filters'
import { beijingParts, shortDay } from './format'
import { CATEGORY_LABEL } from './labels'
import { useFinanceNews } from './useFinanceNews'
import type { ThemeId } from './types'
import './financeNews.css'

const LIMIT = 5

/** 题材页里的「本周相关新闻」：读财经热点周文件，按题材关键词匹配，列最相关的 5 个事件。 */
export default function ThemeNews({ theme }: { theme: ThemeId }): JSX.Element {
  const { state, retry } = useFinanceNews()
  const view = state.status === 'ready' ? state.view : null
  const events = useMemo(() => view ? rankThemeEvents(view, theme) : [], [view, theme])
  const all = `/invest/news?theme=${theme}`

  if (state.status === 'loading') return <p className="fn-theme__note" role="status">正在读取本周新闻…</p>
  if (state.status === 'error') {
    return <p className="fn-theme__note">本周新闻暂时取不到。<button type="button" className="fn-text-button" onClick={retry}>重试</button></p>
  }
  if (!view) return <></>
  const range = `${shortDay(view.window.from)}–${shortDay(view.window.to)}`
  if (!events.length) {
    return <p className="fn-theme__note">{range}没有匹配到和这个题材相关的新闻。匹配按关键词进行，可能有遗漏，可到<Link to="/invest/news">财经热点</Link>里搜索。</p>
  }
  return <div className="fn-theme">
    <p className="fn-theme__note">{range}，标题提到这个题材的有 {events.length} 个事件（大盘综述不算），列最相关的 {Math.min(LIMIT, events.length)} 个。来源华尔街见闻，只列标题，内容以原文为准。</p>
    <ol className="fn-theme__list">
      {events.slice(0, LIMIT).map(event => {
        const item = view.itemsById.get(event.itemIds[0])
        if (!item) return null
        return <li key={event.id} className="fn-theme__item">
          <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
          <span className="fn-theme__meta">
            <time dateTime={item.publishedAt}>{beijingParts(item.publishedAt).monthDay}</time>
            <span>{CATEGORY_LABEL[item.category]}</span>
            {event.itemIds.some(id => view.itemsById.get(id)?.unverified) && <span className="fn-theme__flag">待核实</span>}
            {event.itemIds.length > 1 && <span>{event.itemIds.length} 条相关报道</span>}
          </span>
        </li>
      })}
    </ol>
    <Link className="fn-theme__all" to={all}>在财经热点里看更多（含只在摘录里提到的） →</Link>
  </div>
}
