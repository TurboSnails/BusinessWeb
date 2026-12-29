import React, { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { entryLabel, topLevelLinks, type InvestDesk } from '../../data/siteMap'
import SmartLink from '../SmartLink'

/** 指到左侧菜单的一个分类时，在旁边列出它的全部功能，点一次就到 */
export default function DeskFlyout({ desk, top, here, onPick }: {
  desk: InvestDesk
  /** 指着的那一行离菜单顶边多远 */
  top: number
  here: string | null
  onPick: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  // 跟指着的那一行对齐；太靠下时往上收，不超出屏幕
  useLayoutEffect(() => {
    const box = ref.current
    const rail = box?.closest<HTMLElement>('.ivs__rail')
    if (!box || !rail) return
    box.style.top = `${Math.max(8, Math.min(top - 8, rail.clientHeight - box.offsetHeight - 12))}px`
  }, [desk, top])
  const groups = desk.groups.map(g => ({ g, links: topLevelLinks(g) })).filter(x => !x.g.collapsed && x.links.length)
  const count = groups.reduce((n, x) => n + x.links.length, 0)
  return (
    <div ref={ref} className="ivf" role="group" aria-label={`${desk.title}的功能`} data-wide={count > 7 || undefined}
      onClick={e => { if ((e.target as HTMLElement).closest('a')) onPick() }}>
      <Link className="ivf__head" to={`/invest?section=${desk.id}`}>
        <strong>{desk.title}</strong><ChevronRight size={16} aria-hidden="true" />
        <small>{desk.question}</small>
      </Link>
      <div className="ivf__groups">
        {groups.map(({ g, links }) => <section key={g.id}>
          {groups.length > 1 && <p className="ivm__group">{g.title}</p>}
          <ul>{links.map(l => <li key={l.path}>
            <SmartLink className="ivf__link" to={l.path} data-here={l.path === here || undefined}>
              <b>{entryLabel(l)}</b><small>{l.family?.short ?? l.short}</small>
            </SmartLink>
          </li>)}</ul>
        </section>)}
      </div>
    </div>
  )
}
