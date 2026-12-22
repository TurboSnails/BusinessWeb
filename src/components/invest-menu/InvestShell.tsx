import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, House, Menu, X } from 'lucide-react'
import { INVEST_DESKS, entryLabel, resolveInvestTarget, topLevelLinks } from '../../data/siteMap'
import { resolveInvestTrail } from '../invest-trail/investTrail'
import SectionChrome from '../SectionChrome'
import SmartLink from '../SmartLink'
import { Dialog } from '../ui/Dialog'
import { DESK_ICONS } from './deskIcons'
import '../../styles/invest-theme.css'
import './investMenu.css'

export interface InvestPlace {
  /** 当前分类；null 表示不属于任何分类（入门自测） */
  deskId: string | null
  /** 菜单里高亮的入口地址；页签页高亮它的主入口 */
  path: string | null
  /** 正停在这个入口自己的页面上（不是它下面的详情或页签） */
  exact: boolean
}

/** 当前地址在投资菜单里的位置；不是投资页时返回 null */
export function resolveInvestPlace(pathname: string, search: string, hash: string): InvestPlace | null {
  const here = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (here === '/invest') {
    const params = new URLSearchParams(search)
    if (params.get('q')) return { deskId: null, path: null, exact: false }
    const group = hash.startsWith('#invest-') ? hash.slice('#invest-'.length) : ''
    return { deskId: resolveInvestTarget(params.get('section'), group).desk.id, path: null, exact: false }
  }
  const trail = resolveInvestTrail(pathname, search)
  if (trail) return { deskId: trail.desk.id, path: trail.link.tabOf ?? trail.link.path, exact: trail.atEntry && !trail.link.tabOf }
  return here.startsWith('/invest/') ? { deskId: null, path: null, exact: false } : null
}

/** 九个分类和各自的功能。当前分类默认展开，其余点箭头展开；点分类名进入分类首页 */
function InvestMenu({ place, onNavigate }: { place: InvestPlace; onNavigate?: () => void }): JSX.Element {
  const { pathname } = useLocation()
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  // 换分类后收起之前翻开的，只留当前分类
  useEffect(() => setToggled({}), [place.deskId])
  const atHome = pathname.replace(/\/+$/, '') === '/invest'

  return (
    <nav className="ivm" aria-label="投资菜单" onClick={e => { if ((e.target as HTMLElement).closest('a')) onNavigate?.() }}>
      <Link className="ivm__home" to="/invest"><House className="ivm__icon" aria-hidden="true" />投资首页</Link>
      <ul className="ivm__list ui-tones">
        {INVEST_DESKS.map(desk => {
          const Icon = DESK_ICONS[desk.id]
          const current = desk.id === place.deskId
          const open = toggled[desk.id] ?? current
          const groups = desk.groups.map(g => ({ g, links: topLevelLinks(g) })).filter(x => x.links.length > 0)
          return (
            <li key={desk.id} className="ivm__desk" data-current={current || undefined}>
              <div className="ivm__row">
                <Link className="ivm__title" to={`/invest?section=${desk.id}`} aria-current={current ? (atHome ? 'page' : 'true') : undefined}>
                  <Icon className="ivm__icon" aria-hidden="true" />{desk.title}
                </Link>
                <button type="button" className="ivm__toggle" aria-expanded={open} aria-label={(open ? '收起' : '展开') + desk.title}
                  onClick={() => setToggled(t => ({ ...t, [desk.id]: !open }))}>
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
              {open && <div className="ivm__body">
                {groups.map(({ g, links }) => (
                  <React.Fragment key={g.id}>
                    {groups.length > 1 && links.length > 1 && <p className="ivm__group">{g.title}</p>}
                    <ul>
                      {links.map(l => {
                        const active = l.path === place.path
                        return <li key={l.path}>
                          <SmartLink className="ivm__link" to={l.path} aria-current={active ? (place.exact ? 'page' : 'true') : undefined}>{entryLabel(l)}</SmartLink>
                        </li>
                      })}
                    </ul>
                  </React.Fragment>
                ))}
              </div>}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/**
 * 投资区外壳：宽屏左侧常驻菜单，窄屏收进「投资菜单」按钮。
 * 非投资页也渲染同样的两层 div，进出投资区时不重挂页面。
 */
export default function InvestShell({ children }: { children: React.ReactNode }): JSX.Element {
  const { pathname, search, hash } = useLocation()
  const place = resolveInvestPlace(pathname, search, hash)
  const [open, setOpen] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLElement>(null)
  useEffect(() => setOpen(false), [pathname, search])

  // 菜单比屏幕长时，把当前项滚进菜单自己的可视区；不带动整页
  const activeKey = place ? `${place.deskId}|${place.path}` : ''
  useEffect(() => {
    const rail = railRef.current
    const item = rail?.querySelector<HTMLElement>('.ivm__link[aria-current]') ?? rail?.querySelector<HTMLElement>('.ivm__title[aria-current]')
    if (!rail || !item) return
    const r = rail.getBoundingClientRect()
    const i = item.getBoundingClientRect()
    if (i.top < r.top || i.bottom > r.bottom) rail.scrollTop += i.top - r.top - r.height / 3
  }, [activeKey])

  useEffect(() => {
    if (!open) return
    // 打开时把当前项滚进可视区；拉宽到左侧菜单出现时自动关掉，解除滚动锁
    sheetRef.current?.querySelector<HTMLElement>('.ivm__link[aria-current]')?.scrollIntoView?.({ block: 'center' })
    const wide = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 1280px)') : null
    const onWide = (e: { matches: boolean }) => { if (e.matches) setOpen(false) }
    wide?.addEventListener('change', onWide)
    return () => wide?.removeEventListener('change', onWide)
  }, [open])

  const desk = place && INVEST_DESKS.find(d => d.id === place.deskId)
  return (
    <div className={place ? 'ivs' : undefined}>
      {place && <aside className="ivs__rail" ref={railRef}><InvestMenu place={place} /></aside>}
      <div className={place ? 'ivs__main' : undefined}>
        {place && <div className="ivs__bar">
          <button type="button" className="ivs__open" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            <Menu size={17} aria-hidden="true" />投资菜单{desk && <span>{desk.title}</span>}
          </button>
        </div>}
        <SectionChrome />
        {children}
      </div>
      {place && <Dialog open={open} onClose={() => setOpen(false)} className="ivs-sheet" title="投资菜单">
        <button type="button" className="ivs-sheet__close" aria-label="关闭菜单" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
        <div ref={sheetRef}><InvestMenu place={place} onNavigate={() => setOpen(false)} /></div>
      </Dialog>}
    </div>
  )
}
