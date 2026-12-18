import React, { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { entryLabel, tabFamily, tabLabel, topLevelLinks, type HubLink } from '../data/siteMap'
import { scrollChildIntoViewX, useOverflowFade } from '../hooks/useOverflowFade'
import SmartLink from './SmartLink'
import { useInvestTrail } from './invest-trail/useInvestTrail'
import './invest-trail/investTrail.css'

/**
 * 切换条里哪一项是当前页：带查询串的页签（候选池 ?tab=research）要路径与查询参数都对上；
 * 否则是当前页本身，或当前页挂在其下的那一项（/daily-analysis/legacy → /daily-analysis）。
 */
export function activeTabPath(items: HubLink[], link: HubLink, pathname: string, search: string): string | null {
  const params = new URLSearchParams(search)
  for (const l of items) {
    const [base, query] = l.path.split('?')
    if (!query || base !== pathname) continue
    if ([...new URLSearchParams(query)].every(([k, v]) => params.get(k) === v)) return l.path
  }
  // 父入口和子页同时作为页签时，优先高亮精确匹配的子页。
  const hit = items.find(l => l.path === link.path && !l.path.includes('?'))
    ?? items.find(l => !l.path.includes('?') && link.path.startsWith(l.path + '/'))
  return hit?.path ?? null
}

export default function SectionChrome(): JSX.Element | null {
  const { pathname, search } = useLocation()
  const trail = useInvestTrail(pathname, search)
  const currentRef = useRef<HTMLAnchorElement | null>(null)
  const { ref: overflowRef, sync: syncOverflow } = useOverflowFade<HTMLElement>()
  const [expanded, setExpanded] = useState(false)

  // 换页后窄屏路径收回成「直接上级 + 当前」
  useEffect(() => setExpanded(false), [pathname, search])

  // 只滚横向容器，避免 scrollIntoView 带动整页纵向跳动
  useEffect(() => {
    const child = currentRef.current
    const container = child?.parentElement
    if (child && container) scrollChildIntoViewX(container, child)
    syncOverflow()
    const id = requestAnimationFrame(syncOverflow)
    return () => cancelAnimationFrame(id)
  }, [pathname, search, syncOverflow])

  if (!trail) return null
  const { group, link, crumbs, atEntry } = trail
  // 有独立页签组时只列这一组，其余页面列同组入口。
  const family = tabFamily(group, link)
  const links = family ?? topLevelLinks(group)
  const items = links.filter(l => !l.path.startsWith(pathname + '?') || l.path === link.path)
  const labelOf = family ? tabLabel : entryLabel
  const activePath = activeTabPath(items, link, pathname, search)
  // 只在入口自己的页面上列同组切换条；详情、记录、章节与自带页签的子页靠面包屑上行，不再叠一条横栏
  const showTabs = atEntry && items.length > 1
  const last = crumbs.length - 1

  return (
    <div className="section-chrome itrail-host">
      <nav className="itrail" aria-label="面包屑" data-expanded={expanded || undefined} data-depth={crumbs.length}>
        <ol className="itrail__list" id="invest-trail-list">
          {crumbs.map((c, i) => (
            <li key={c.key} className="itrail__item" data-near={i >= last - 1 || undefined}>
              {c.to
                ? <SmartLink className="itrail__link" to={c.to}>{c.label}</SmartLink>
                : <span className="itrail__current" aria-current="page">{c.label}</span>}
              {c.hint && <span className="itrail__hint">{c.hint}</span>}
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="itrail__more"
          aria-expanded={expanded}
          aria-controls="invest-trail-list"
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? '收起路径' : '完整路径'}
        </button>
      </nav>
      {link.archived && <p className="section-archived" role="note">{link.archived}</p>}
      {showTabs && (
        <nav className="section-tabs" aria-label={family ? '页签' : '同组页面'} ref={overflowRef}>
          {items.map(l => {
            const active = l.path === activePath
            return (
              <SmartLink
                key={l.path}
                to={l.path}
                ref={active ? currentRef : undefined}
                className={active ? 'section-tabs__link is-active' : 'section-tabs__link'}
                aria-current={active ? 'page' : undefined}
              >
                {labelOf(l)}
              </SmartLink>
            )
          })}
        </nav>
      )}
    </div>
  )
}
