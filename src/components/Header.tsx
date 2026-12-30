import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BookOpen, Bot, ChartLine, Compass, House, Info, Menu, LayoutGrid, Search, Star, X, type LucideIcon } from 'lucide-react'
import { NAV_ITEMS, isNavActive } from '../data/siteMap'
import { useCommandPalette } from './CommandPalette'
import { OPEN_INVEST_MENU, resolveInvestPlace } from './invest-menu/InvestShell'
import { useHoverPeek } from './invest-menu/useHoverPeek'
import PinButton from '../features/pins/PinButton'
import SkyButton from '../features/sky/SkyButton'
import { SkyFace } from '../features/sky/SkyFace'
import { useThemeName } from '../features/sky/useSky'
import { paletteShortcut } from '../utils/shortcut'

const PinsSheet = lazy(() => import('../features/pins/PinsSheet'))
const InvestMega = lazy(() => import('./invest-menu/InvestMega'))

const NAV_ICONS: Record<string, LucideIcon> = {
  '/': House,
  '/invest': ChartLine,
  '/ai': Bot,
  '/blog': BookOpen,
  '/directory': LayoutGrid,
  '/life': Compass,
  '/about': Info,
}

const SHORTCUT = paletteShortcut()
const NARROW_MQ = '(max-width: 767px)'

function setInert(el: Element | null, on: boolean): void {
  if (!el) return
  if (on) el.setAttribute('inert', '')
  else el.removeAttribute('inert')
}

export default function Header(): JSX.Element {
  const { pathname, search, hash, key } = useLocation()
  const theme = useThemeName()
  const [open, setOpen] = useState(false)
  const [pinsOpen, setPinsOpen] = useState(false)
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(NARROW_MQ).matches
      : false,
  )
  const palette = useCommandPalette()
  // 顶栏链接也可直接点击，给点击留出时间，侧栏仍然快速展开。
  const mega = useHoverPeek<true>(320)
  const { close: closeMega } = mega
  const toggleRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const wasOpen = useRef(false)
  const marker = useRef<HTMLSpanElement>(null)
  const lastLink = useRef<HTMLElement | null>(null)

  // 只移动选中底色。用当前布局下两个链接的位置，避免窗口缩放后从旧坐标滑入。
  useLayoutEffect(() => {
    const chip = marker.current
    const previous = lastLink.current
    lastLink.current = chip?.parentElement ?? null
    if (!chip?.animate || !previous || previous === lastLink.current || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = previous.getBoundingClientRect()
    const to = chip.getBoundingClientRect()
    if (!from.width || !to.width || from.top !== to.top) return
    chip.animate([
      { transform: `translateX(${from.left - to.left}px) scaleX(${from.width / to.width})` },
      { transform: 'none' },
    ], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' })
  }, [pathname])

  // 懒加载期间保留已展开的菜单，等目标页就绪再一起切换。
  useLayoutEffect(() => { closeMega() }, [key, closeMega])

  // 路由变化时关闭抽屉
  useEffect(() => {
    setOpen(false)
    setPinsOpen(false)
  }, [pathname, search])

  // 窄屏：搜索按钮 aria-label 不带快捷键
  useEffect(() => {
    const mql = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_MQ) : null
    if (!mql) return
    const sync = () => setNarrow(mql.matches)
    sync()
    mql.addEventListener('change', sync)
    return () => mql.removeEventListener('change', sync)
  }, [])

  // 抽屉打开时锁定背景滚动、inert 被遮住的页面、Esc 关闭并回焦；Tab 在菜单按钮与抽屉链接间循环
  useEffect(() => {
    const main = document.getElementById('main-content')
    const footer = document.querySelector('footer.site-footer, footer')
    const chrome = document.querySelector('.section-chrome')
    const menuBar = document.querySelector('.ivs__bar')

    if (!open) {
      document.body.style.overflow = ''
      setInert(main, false)
      setInert(footer, false)
      setInert(chrome, false)
      setInert(menuBar, false)
      if (wasOpen.current) {
        wasOpen.current = false
        // 关闭后焦点回到菜单按钮（原焦点可能已在被 inert 的页面上）
        toggleRef.current?.focus()
      }
      return
    }

    wasOpen.current = true
    document.body.style.overflow = 'hidden'
    setInert(main, true)
    setInert(footer, true)
    setInert(chrome, true)
    setInert(menuBar, true)

    const focusables = (): HTMLElement[] => {
      const items: HTMLElement[] = []
      if (toggleRef.current) items.push(toggleRef.current)
      drawerRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])').forEach(el => items.push(el))
      return items
    }

    // 打开后把焦点放进抽屉第一个链接，避免停在被遮住的页面上
    const firstLink = drawerRef.current?.querySelector<HTMLElement>('a[href]')
    firstLink?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        return
      }
      if (e.key !== 'Tab') return
      const list = focusables()
      if (list.length === 0) return
      const i = list.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      if (e.shiftKey) {
        list[(i <= 0 ? list.length : i) - 1]?.focus()
      } else {
        list[(i + 1) % list.length]?.focus()
      }
    }
    document.addEventListener('keydown', onKey)

    // 旋转屏幕或拉宽窗口越过桌面断点时，抽屉已被 CSS 隐藏，要同步关闭并解除滚动锁
    const mql = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 768px)') : null
    const onWide = (e: { matches: boolean }) => {
      if (e.matches) setOpen(false)
    }
    mql?.addEventListener('change', onWide)
    return () => {
      document.removeEventListener('keydown', onKey)
      mql?.removeEventListener('change', onWide)
      document.body.style.overflow = ''
      setInert(main, false)
      setInert(footer, false)
      setInert(chrome, false)
      setInert(menuBar, false)
    }
  }, [open])

  const openSearch = () => { setOpen(false); palette.open() }
  // 已经在投资区时，底部的「投资」直接打开投资菜单，不用先回投资首页
  const inInvest = resolveInvestPlace(pathname, search, hash) !== null

  return <>
    <header className="site-header">
      <div className="site-header__bar">
        <Link to="/" className="site-brand" onClick={() => setOpen(false)}>
          <SkyFace night={theme === 'dark'} size={36} />
          <span className="site-brand__name">Live</span>
        </Link>

        <nav className="site-nav" aria-label="主导航">
          {NAV_ITEMS.map(item => {
            const active = isNavActive(item.path, pathname)
            return (
              <Link
                key={item.path}
                to={item.path}
                className={active ? 'site-nav__link is-active' : 'site-nav__link'}
                aria-current={active ? 'page' : undefined}
                {...(item.path === '/invest' ? {
                  onPointerEnter: (e: React.PointerEvent) => mega.peek(true, e),
                  onPointerDown: mega.keep,
                  onPointerLeave: mega.leave,
                  onClick: mega.keep,
                } : {})}
              >
                {active && <span className="site-nav__marker" aria-hidden="true" ref={marker} />}
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="site-header__tools">
          <PinButton />
          {!narrow && <button
            type="button"
            className="site-search-btn"
            aria-label={`搜索全站 ${SHORTCUT.keys}`}
            aria-keyshortcuts="Meta+k Control+k"
            title={`搜索全站：页面、页签、正文和公司；没输入时可打开全站蒲公英（${SHORTCUT.spoken}）`}
            onClick={openSearch}
          >
            <Search size={18} aria-hidden="true" />
            <span className="site-search-btn__text">搜索全站</span>
            <kbd className="site-search-btn__kbd" aria-hidden="true">{SHORTCUT.keys}</kbd>
          </button>}
          <SkyButton />
        </div>
      </div>

      {mega.value && <Suspense fallback={null}><InvestMega onEnter={mega.keep} onLeave={mega.leave} onPick={closeMega} /></Suspense>}

      {open && (
        <nav ref={drawerRef} className="site-drawer" aria-label="移动导航">
          {NAV_ITEMS.map(item => {
            const active = isNavActive(item.path, pathname)
            const Icon = NAV_ICONS[item.path] ?? Compass
            return (
              <Link
                key={item.path}
                to={item.path}
                className={active ? 'site-drawer__link is-active' : 'site-drawer__link'}
                aria-current={active ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                <Icon size={22} aria-hidden="true" />
                {item.label}
              </Link>
            )
          })}
        </nav>
      )}
    </header>

    <nav className="tabbar" aria-label="底部导航">
      <Link to="/" className="tabbar__item" aria-current={pathname === '/' ? 'page' : undefined}><House size={22} aria-hidden="true" />首页</Link>
      {inInvest
        ? <button type="button" className="tabbar__item" data-here aria-haspopup="dialog" onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_INVEST_MENU)) }}><ChartLine size={22} aria-hidden="true" />投资菜单</button>
        : <Link to="/invest" className="tabbar__item"><ChartLine size={22} aria-hidden="true" />投资</Link>}
      <button type="button" className="tabbar__item" aria-label={narrow ? '搜索全站' : '搜索'} onClick={openSearch}><Search size={22} aria-hidden="true" />搜索</button>
      <button type="button" className="tabbar__item" aria-haspopup="dialog" aria-expanded={pinsOpen} onClick={() => { setOpen(false); setPinsOpen(true) }}><Star size={22} aria-hidden="true" />常用</button>
      <button
        ref={toggleRef}
        type="button"
        className="tabbar__item"
        aria-label={open ? '关闭菜单' : '打开菜单'}
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}菜单
      </button>
    </nav>
    {pinsOpen && <Suspense fallback={null}><PinsSheet onClose={() => setPinsOpen(false)} /></Suspense>}
  </>
}
