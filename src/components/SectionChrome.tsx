import React, { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { entryLabel, findInvestEntry, INVEST_GROUPS, tabFamily, tabLabel, topLevelLinks, type HubLink } from '../data/siteMap'
import { scrollChildIntoViewX, useOverflowFade } from '../hooks/useOverflowFade'
import SmartLink from './SmartLink'

/**
 * 当前页在站点地图里挂在另一页之下（路径是它的子路径，如 /invest/strategy/spec 之于 /invest/strategy）时，
 * 面包屑多一级上级页：Live › 投资 › 仓位规则 › 综合策略 › 策略说明书。页面自身就不必再放「← 返回上级」链接。
 */
export function parentCrumb(link: HubLink): HubLink | null {
  let best: HubLink | null = null
  for (const group of INVEST_GROUPS) {
    for (const l of group.links) {
      const base = l.path.replace(/\/$/, '')
      if (l.path === link.path || !link.path.startsWith(base + '/')) continue
      if (!best || l.path.length > best.path.length) best = l
    }
  }
  return best
}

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
  const hit = items.find(l => !l.path.includes('?') && (l.path === link.path || link.path.startsWith(l.path + '/')))
  return hit?.path ?? null
}

// 只有目录中的页面需要插画。读书、个股、笔记等详情保留自己的标题和紧凑导航。
function sectionScene(group: string, pathname: string, link: HubLink) {
  if (pathname.replace(/\/$/, '') !== link.path.split('?')[0].replace(/\/$/, '') || group === 'rules') return
  if (group === 'portfolio' || group === 'personal') return 'portfolio'
  if (group === 'mandate' || group === 'today' || group === 'third-party') return 'markets'
  return 'research'
}

export default function SectionChrome(): JSX.Element | null {
  const { pathname, search } = useLocation()
  const local = pathname === '/invest/my-plan' && new URLSearchParams(search).get('view') === 'local'
  const entry = findInvestEntry(local ? pathname + '?view=local' : pathname)
  const currentRef = useRef<HTMLAnchorElement | null>(null)
  const { ref: overflowRef, sync: syncOverflow } = useOverflowFade<HTMLElement>()

  // 只滚横向容器，避免 scrollIntoView 带动整页纵向跳动
  useEffect(() => {
    const child = currentRef.current
    const container = child?.parentElement
    if (child && container) scrollChildIntoViewX(container, child)
    syncOverflow()
    const id = requestAnimationFrame(syncOverflow)
    return () => cancelAnimationFrame(id)
  }, [pathname, search, syncOverflow])

  if (!entry) return null
  const { group, link } = entry
  const parent = parentCrumb(link)
  // 有独立页签组时只列这一组，其余页面列同组入口。
  const family = tabFamily(group, link)
  // 页内已有视图切换时，外层仅保留目的地，面包屑仍显示准确的视图名。
  const links = family ?? topLevelLinks(group)
  const items = links.filter(l => !l.path.startsWith(pathname + '?') || l.path === link.path)
  const labelOf = family ? tabLabel : entryLabel
  const activePath = activeTabPath(items, link, pathname, search)
  const view = activeTabPath(links, link, pathname, search)
  const current = links.find(l => l.path === view && l.path.includes('?')) ?? link
  const scene = sectionScene(group.id, pathname, link)
  // 公司详情已有面包屑 +「返回公司研究」，组药丸与之重复（M10）
  const hideSiblings = /^\/research-notes\/[^/]+\/[^/]+/.test(pathname)
  const showTabs = !hideSiblings && items.length > 1

  return (
    <div className={showTabs && !parent ? 'section-chrome section-chrome--tabs' : 'section-chrome'}>
      <nav className="breadcrumb" aria-label="面包屑" data-scene={scene}>
        <span className="breadcrumb__trail">
          <Link to="/">Live</Link>
          <span aria-hidden="true">›</span>
          <Link to="/invest">投资</Link>
          <span aria-hidden="true">›</span>
          <Link to={`/invest#invest-${group.id}`}>{group.title}</Link>
          <span className="breadcrumb__separator" aria-hidden="true">›</span>
          {parent && (
            <>
              <Link to={parent.path}>{parent.label}</Link>
              <span className="breadcrumb__separator" aria-hidden="true">›</span>
            </>
          )}
        </span>
        <span className="breadcrumb__current" aria-current="page">{current.label}</span>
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
