import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/**
 * 全站滚动位置管理（浏览器原生恢复对懒加载页无效：返回时页面还没长高，位置被截断）。
 *
 * 规则：
 * - 每个历史条目（location.key）记一个 scrollY，存 sessionStorage；滚动时节流写入，离开条目时补写一次。
 * - POP（返回 / 前进 / 刷新）：有记录就恢复，页面高度不够时逐帧重试，最多约 3 秒；
 *   用户一滚轮、触摸、按键或按下鼠标就停止，不和用户抢。没有记录则不动（带 hash 的交给 ScrollToHash）。
 * - PUSH / REPLACE：
 *   - 带 hash：不动，交给 ScrollToHash 定位；
 *   - 路径不变、只改 search（页签、筛选）：不动，由页面自己决定（如研究中切页签时回到页签处）；
 *   - 其余（换页面）：回到顶部。页面里不必再写挂载时的 window.scrollTo(0, 0)。
 */

const STORAGE_KEY = 'scroll-positions:v1'
const MAX_ENTRIES = 80
const SAVE_THROTTLE_MS = 200
const RESTORE_TIMEOUT_MS = 3000
/** 到位后再观察这么久，期间被页面重排挤掉就补回去 */
const RESTORE_SETTLE_MS = 400

interface Saved { y: number; path: string; t: number }

let memory: Record<string, Saved> | null = null

function load(): Record<string, Saved> {
  if (memory) return memory
  memory = {}
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (parsed && typeof parsed === 'object') memory = parsed as Record<string, Saved>
  } catch {
    /* 隐私模式 / 存储被禁用 / 旧格式：只用内存 */
  }
  return memory
}

function persist(): void {
  const map = load()
  const keys = Object.keys(map)
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => map[a].t - map[b].t).slice(0, keys.length - MAX_ENTRIES).forEach(k => delete map[k])
  }
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* 存不下就只留在内存里 */
  }
}

function save(key: string, path: string, y: number): void {
  load()[key] = { y: Math.max(0, Math.round(y)), path, t: Date.now() }
  persist()
}

/** 该历史条目是否有可恢复的位置（路径必须一致，防止首屏 key 'default' 撞上别的页面） */
export function savedScroll(key: string, path: string): number | null {
  const hit = load()[key]
  return hit && hit.path === path && Number.isFinite(hit.y) ? hit.y : null
}

/** 仅供测试：清掉内存缓存，让下次读取重新走 sessionStorage */
export function resetScrollMemoryForTests(): void {
  memory = null
}

function maxScroll(): number {
  const doc = document.documentElement
  return Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0) - window.innerHeight
}

export default function ScrollManager(): null {
  const location = useLocation()
  const navType = useNavigationType()
  const path = location.pathname + location.search
  const current = useRef({ key: location.key, path })
  const lastY = useRef(0)
  const restoring = useRef(false)
  const prevPathname = useRef<string | null>(null)

  useEffect(() => {
    if (!('scrollRestoration' in window.history)) return
    const old = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = old
    }
  }, [])

  // 记录滚动：lastY 每次滚动都更新，写存储节流。滚动事件只在渲染帧里派发，
  // 不会插进路由切换那次同步提交之间，所以切换时 lastY 仍是旧页面的位置。
  useEffect(() => {
    let timer: number | undefined
    const flush = (): void => {
      timer = undefined
      save(current.current.key, current.current.path, lastY.current)
    }
    const onScroll = (): void => {
      if (restoring.current) return
      lastY.current = window.scrollY
      if (timer === undefined) timer = window.setTimeout(flush, SAVE_THROTTLE_MS)
    }
    const onHide = (): void => {
      if (timer !== undefined) window.clearTimeout(timer)
      flush()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', onHide)
    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', onHide)
    }
  }, [])

  // 路由切换：同一次提交里先把旧条目的位置写下，再决定新条目滚到哪里
  useLayoutEffect(() => {
    const prev = current.current
    if (prev.key !== location.key) save(prev.key, prev.path, lastY.current)
    current.current = { key: location.key, path }
    const samePage = prevPathname.current === location.pathname
    const first = prevPathname.current === null
    prevPathname.current = location.pathname

    if (navType === 'POP') {
      const target = savedScroll(location.key, path)
      if (target === null) {
        lastY.current = window.scrollY
        return
      }
      lastY.current = target
      return restore(target, restoring, y => {
        lastY.current = y
        save(location.key, path, y)
      })
    }

    if (first || location.hash || samePage) {
      lastY.current = window.scrollY
      return
    }
    window.scrollTo(0, 0)
    lastY.current = 0
    // location.key 足够区分条目；path 只随 key 一起变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  return null
}

/**
 * 逐帧尝试滚到 target，直到到位且稳定、超时或用户介入（之后调用 onSettled 记下实际位置）。
 * 返回的取消函数用于路由再次切换：此时不记位置，旧条目保留原目标值。
 */
function restore(target: number, restoring: { current: boolean }, onSettled: (y: number) => void): () => void {
  restoring.current = true
  const start = performance.now()
  let reachedAt: number | null = null
  let frame = 0
  let stopped = false
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => attempt()) : null

  const cancel = (): void => {
    if (stopped) return
    stopped = true
    restoring.current = false
    cancelAnimationFrame(frame)
    ro?.disconnect()
    for (const ev of USER_EVENTS) window.removeEventListener(ev, stop)
  }
  const stop = (): void => {
    if (stopped) return
    cancel()
    onSettled(window.scrollY)
  }

  function attempt(): void {
    if (stopped) return
    const now = performance.now()
    const reachable = maxScroll() >= target - 1
    if (Math.abs(window.scrollY - target) > 1) {
      window.scrollTo(0, target)
      reachedAt = null
    }
    if (reachable && Math.abs(window.scrollY - target) <= 1) {
      if (reachedAt === null) reachedAt = now
      else if (now - reachedAt >= RESTORE_SETTLE_MS) return stop()
    }
    if (now - start >= RESTORE_TIMEOUT_MS) return stop()
  }

  const loop = (): void => {
    attempt()
    if (!stopped) frame = requestAnimationFrame(loop)
  }

  for (const ev of USER_EVENTS) window.addEventListener(ev, stop, { passive: true })
  if (document.body) ro?.observe(document.body)
  // 首次尝试放到下一帧：页面自己的挂载副作用（含仍残留的 scrollTo(0, 0)）先跑完
  frame = requestAnimationFrame(loop)
  return cancel
}

const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const
