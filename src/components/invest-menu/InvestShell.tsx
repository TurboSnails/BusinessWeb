import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, House, Menu, PanelLeftClose, PanelLeftOpen, Search, Star, X } from 'lucide-react'
import { INVEST_DESKS, entryLabel, resolveInvestTarget, topLevelLinks, type HubLink, type InvestDesk } from '../../data/siteMap'
import { usePins } from '../../features/pins/store'
import { currentPagePath } from '../../features/recent-pages/useTrackRecent'
import { resolveInvestTrail } from '../invest-trail/investTrail'
import SectionChrome from '../SectionChrome'
import SmartLink from '../SmartLink'
import { Dialog } from '../ui/Dialog'
import { DESK_ICONS } from './deskIcons'
import DeskFlyout from './DeskFlyout'
import { useHoverPeek } from './useHoverPeek'
import '../../styles/invest-theme.css'
import './investMenu.css'

/** 手机底部导航里的「投资菜单」用这个事件叫开菜单 */
export const OPEN_INVEST_MENU = 'live:invest-menu'

export interface InvestPlace {
  /** 投资首页、搜索、入门自测不高亮分类 */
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
    if (!params.get('section') && !group) return { deskId: null, path: '/invest', exact: true }
    return { deskId: resolveInvestTarget(params.get('section'), group).desk.id, path: null, exact: false }
  }
  const trail = resolveInvestTrail(pathname, search)
  if (trail) return { deskId: trail.desk.id, path: trail.link.tabOf ?? trail.link.path, exact: trail.atEntry && !trail.link.tabOf }
  return here.startsWith('/invest/') ? { deskId: null, path: null, exact: false } : null
}

const RAIL_KEY = 'live.rail'
const readMini = (): boolean => { try { return localStorage.getItem(RAIL_KEY) === 'mini' } catch { return false } }

const ENTRIES = INVEST_DESKS.flatMap(desk => desk.groups.flatMap(g => topLevelLinks(g).map(l => ({ desk, group: g.title, link: l }))))
const matches = (word: string) => {
  const q = word.toLowerCase()
  return ENTRIES.filter(e => [entryLabel(e.link), e.link.label, e.desk.title, e.group].some(t => t.toLowerCase().includes(q)))
}

/** 指到哪个分类、它在菜单里的高度；已经展开的分类不用再弹 */
type Peek = (desk: InvestDesk | null, e: React.PointerEvent<HTMLElement>) => void

/** 自己收藏的页面，排在十个分类前面。当前页在这里也标出来 */
function MenuPins(): JSX.Element | null {
  const { pathname, search } = useLocation()
  const pins = usePins()
  if (!pins.length) return null
  const here = currentPagePath(pathname, search)
  return <div className="ivm__pins">
    <p className="ivm__group"><Star size={14} aria-hidden="true" />我的常用</p>
    <ul>{pins.map(p => <li key={p.path}><SmartLink className="ivm__link" to={p.path} data-here={p.path === here || undefined}>{p.label}</SmartLink></li>)}</ul>
  </div>
}

/** 十个分类和各自的功能。当前分类默认展开，其余用鼠标指一下就在旁边列出功能，也能点箭头就地展开；上面能打字直接找 */
function InvestMenu({ place, onNavigate, onPeek }: { place: InvestPlace; onNavigate?: () => void; onPeek?: Peek }): JSX.Element {
  const { pathname } = useLocation()
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const [word, setWord] = useState('')
  // 换分类后收起之前翻开的，只留当前分类
  useEffect(() => setToggled({}), [place.deskId])
  useEffect(() => setWord(''), [pathname])
  const atHome = pathname.replace(/\/+$/, '') === '/invest'
  const typed = word.trim()
  const found = typed ? matches(typed) : null
  const entry = (l: HubLink, note?: string) => <li key={l.path}>
    <SmartLink className="ivm__link" to={l.path} aria-current={l.path === place.path ? (place.exact ? 'page' : 'true') : undefined}>{entryLabel(l)}{note && <small>{note}</small>}</SmartLink>
  </li>

  return (
    <nav className="ivm" aria-label="投资菜单" onClick={e => { if ((e.target as HTMLElement).closest('a')) onNavigate?.() }}>
      <label className="ivm__find">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={word} placeholder="找功能" aria-label="在投资菜单里找功能" autoComplete="off"
          onChange={e => setWord(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && word) { e.stopPropagation(); setWord('') } }} />
      </label>
      {found ? <div className="ivm__found" role="status">
        {found.length ? <ul>{found.map(e => entry(e.link, e.desk.title))}</ul> : <p>没有叫「{typed}」的功能，换个词试试。</p>}
      </div> : <>
      <Link className="ivm__home" to="/invest" aria-current={place.path === '/invest' ? 'page' : undefined}><House className="ivm__icon" aria-hidden="true" />投资首页</Link>
      <MenuPins />
      <ul className="ivm__list">
        {INVEST_DESKS.map(desk => {
          const Icon = DESK_ICONS[desk.id]
          const current = desk.id === place.deskId
          const open = toggled[desk.id] ?? current
          const groups = desk.groups.map(g => ({ g, links: topLevelLinks(g) })).filter(x => x.links.length > 0)
          return (
            <li key={desk.id} className="ivm__desk" data-current={current || undefined} onPointerEnter={onPeek && (e => onPeek(open ? null : desk, e))}>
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
                    <ul>{links.map(l => entry(l))}</ul>
                  </React.Fragment>
                ))}
              </div>}
            </li>
          )
        })}
      </ul>
      </>}
    </nav>
  )
}

/** 收起后的窄栏：只留图标，把宽度让给表格 */
function MiniMenu({ place, onPeek }: { place: InvestPlace; onPeek: Peek }): JSX.Element {
  return <nav className="ivm-mini" aria-label="投资菜单">
    <Link to="/invest" title="投资首页" aria-label="投资首页" aria-current={place.path === '/invest' ? 'page' : undefined}><House className="ivm__icon" aria-hidden="true" /></Link>
    {INVEST_DESKS.map(desk => {
      const Icon = DESK_ICONS[desk.id]
      return <Link key={desk.id} to={`/invest?section=${desk.id}`} aria-label={desk.title} aria-current={desk.id === place.deskId ? 'true' : undefined} onPointerEnter={e => onPeek(desk, e)}><Icon className="ivm__icon" aria-hidden="true" /></Link>
    })}
  </nav>
}

/**
 * 投资区外壳：宽屏左侧常驻菜单，窄屏收进「投资菜单」按钮。
 * 非投资页也渲染同样的两层 div，进出投资区时不重挂页面。
 */
export default function InvestShell({ children }: { children: React.ReactNode }): JSX.Element {
  const { pathname, search, hash } = useLocation()
  const place = resolveInvestPlace(pathname, search, hash)
  const [open, setOpen] = useState(false)
  const [mini, setMini] = useState(readMini)
  const sheetRef = useRef<HTMLDivElement>(null)
  const railRef = useRef<HTMLDivElement>(null)
  const fly = useHoverPeek<{ desk: InvestDesk; top: number }>()
  const peek: Peek = (desk, e) => {
    const rail = e.currentTarget.closest('.ivs__rail')
    fly.peek(desk && rail ? { desk, top: e.currentTarget.getBoundingClientRect().top - rail.getBoundingClientRect().top } : null, e)
  }
  useEffect(() => setOpen(false), [pathname, search])
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(OPEN_INVEST_MENU, show)
    return () => window.removeEventListener(OPEN_INVEST_MENU, show)
  }, [])

  // 菜单比屏幕长时，把当前项滚进菜单自己的可视区；不带动整页
  const activeKey = place ? `${place.deskId}|${place.path}` : ''
  useEffect(() => {
    const rail = railRef.current
    const item = rail?.querySelector<HTMLElement>('.ivm__link[aria-current]') ?? rail?.querySelector<HTMLElement>('a[aria-current]')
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

  const flip = () => {
    setMini(!mini)
    try { if (mini) localStorage.removeItem(RAIL_KEY); else localStorage.setItem(RAIL_KEY, 'mini') } catch { /* 存不了就只在这次打开时有效 */ }
  }

  const desk = place && INVEST_DESKS.find(d => d.id === place.deskId)
  return (
    <div className={place ? 'ivs' : undefined} data-rail={place && mini ? 'mini' : undefined}>
      {place && <aside className="ivs__rail" onPointerLeave={fly.leave} onKeyDown={e => { if (e.key === 'Escape') fly.close() }}>
        <div className="ivs__scroll" ref={railRef}>{mini ? <MiniMenu place={place} onPeek={peek} /> : <InvestMenu place={place} onPeek={peek} />}</div>
        {fly.value && <div className="ivf-wrap" onPointerEnter={fly.keep}><DeskFlyout {...fly.value} here={place.path} onPick={fly.close} /></div>}
        <button type="button" className="ivs__flip" aria-label={mini ? '展开左侧栏' : '收起左侧栏'} title={mini ? '展开左侧栏' : '收起左侧栏'} onClick={flip}>
          {mini ? <PanelLeftOpen size={18} aria-hidden="true" /> : <><PanelLeftClose size={18} aria-hidden="true" />收起</>}
        </button>
      </aside>}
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
