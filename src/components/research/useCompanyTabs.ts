// 公司页标签与锚点：任何 #id（直接打开、页内链接、目录、后退前进）都切到所在标签、展开所在折叠并滚到位置。
// 当前标签记在历史条目里，后退前进与刷新能还原；换公司时条目是新的，自然回到第一个标签。
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { savedScroll } from '../ScrollManager'
import { FIRST_TAB, isCompanyTab, type CompanyTabId } from './CompanyTabs'

type EntryState = { cdTab?: unknown; cdDepth?: unknown } | null

const decode = (hash: string): string => {
  try { return decodeURIComponent(hash.slice(1)) } catch { return hash.slice(1) }
}

const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const

/** 滚到位后，上方内容还在加载会把目标挤走：3 秒内跟着补回去，用户一动就停 */
function holdPosition(target: HTMLElement, root: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined') return () => {}
  const ro = new ResizeObserver(() => target.scrollIntoView({ block: 'start' }))
  const stop = (): void => {
    ro.disconnect()
    window.clearTimeout(timer)
    USER_EVENTS.forEach(e => window.removeEventListener(e, stop))
  }
  const timer = window.setTimeout(stop, 3000)
  USER_EVENTS.forEach(e => window.addEventListener(e, stop, { passive: true }))
  ro.observe(root)
  return stop
}

/** 展开目标所在的折叠；目标是折叠里的整张卡片时，滚到折叠的标题行 */
function openTarget(el: HTMLElement): HTMLElement {
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true
  if (el.hasAttribute('data-cd-group')) return document.getElementById('cd-tabs') ?? el
  const fold = el.closest<HTMLElement>('details.cd-fold')
  return fold && (el === fold || el.parentElement?.parentElement === fold) ? fold : el
}

function focusTarget(target: HTMLElement): void {
  const el = target.id === 'cd-tabs' ? target.querySelector<HTMLElement>('[aria-selected=true]')
    : target instanceof HTMLDetailsElement ? target.querySelector<HTMLElement>('summary') : target
  if (!el) return
  if (el === target && !el.hasAttribute('tabindex')) el.tabIndex = -1
  el.focus({ preventScroll: true })
}

export function useCompanyTabs(rootRef: RefObject<HTMLElement>, ready: boolean): {
  tab: CompanyTabId
  selectTab: (id: CompanyTabId) => void
  goTo: (id: string) => void
  /** 本页内跳转过几次：「返回列表」要一次退回这么多步 */
  depth: number
} {
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const state = location.state as EntryState
  const saved = isCompanyTab(state?.cdTab) ? state.cdTab : undefined
  const depth = typeof state?.cdDepth === 'number' ? state.cdDepth : 0
  const [tab, setTab] = useState<CompanyTabId>(saved ?? FIRST_TAB)
  const [target, setTarget] = useState<{ id: string } | null>(null)
  const pending = useRef<string | null>(null)
  const release = useRef<() => void>(() => {})
  const url = location.pathname + location.search
  const lastDepth = useRef<number | null>(null)

  useLayoutEffect(() => {
    pending.current = null
    release.current()
    // 手动改地址栏的 #id：浏览器新建的条目没有路由记录，key 都是 default，会和首屏共用滚动位置。
    // 补一条独立记录，之后和页内跳转走同一条路
    const typed = lastDepth.current !== null && location.key === 'default' && location.hash.length > 1
      && window.history.state === null && window.location.hash === location.hash
    if (typed) {
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: { cdDepth: (lastDepth.current ?? 0) + 1 } })
      return
    }
    lastDepth.current = depth
    if (saved) setTab(saved)
    else if (location.hash.length > 1) pending.current = decode(location.hash)
    else setTab(FIRST_TAB)
    // 只在换历史条目时重算；同一条目内的渲染不改标签。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, location.hash, url])

  // 目标可能随数据晚一步出现（如估值对账），每次渲染都找一次，找到为止
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const id = pending.current
    const el = ready && id ? document.getElementById(id) : null
    if (!id || !el || !rootRef.current?.contains(el)) return
    pending.current = null
    const group = el.closest('[data-cd-group]')?.id
    if (isCompanyTab(group)) setTab(group)
    setTarget({ id })
  })

  // 标签已经显示出来，再展开和滚动
  useLayoutEffect(() => {
    const el = target && document.getElementById(target.id)
    if (!el || !rootRef.current) return
    const at = openTarget(el)
    at.scrollIntoView?.({ block: 'start' })
    focusTarget(at)
    // 后退前进时由全站滚动管理恢复原位置，不和它抢
    if (!(navType === 'POP' && savedScroll(location.key, url) !== null)) release.current = holdPosition(at, rootRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])
  useEffect(() => () => release.current(), [])

  const selectTab = useCallback((id: CompanyTabId) => {
    pending.current = null
    release.current()
    setTab(id)
    navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state: { ...(location.state as object | null), cdTab: id } })
  }, [navigate, location])

  const goTo = useCallback((id: string) => {
    navigate({ pathname: location.pathname, search: location.search, hash: `#${id}` }, { state: { ...(location.state as object | null), cdTab: undefined, cdDepth: depth + 1 } })
  }, [navigate, location, depth])

  return { tab, selectTab, goTo, depth }
}

/** 打印时输出全部标签并展开折叠，打印完还原 */
export function usePrintAll(rootRef: RefObject<HTMLElement>): void {
  useEffect(() => {
    let opened: HTMLDetailsElement[] = []
    const before = (): void => {
      opened = [...(rootRef.current?.querySelectorAll<HTMLDetailsElement>('details:not([open])') ?? [])]
      opened.forEach(d => { d.open = true })
    }
    const after = (): void => { opened.forEach(d => { d.open = false }); opened = [] }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after) }
  }, [rootRef])
}
