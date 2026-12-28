import { useSyncExternalStore } from 'react'
import { applySky, readMode, resolveSky, SKY_KEY, writeMode, type Sky, type SkyMode } from './sky'

// 全站共用一份天色：顶栏按钮、首页日轨、画布图表都读这里。
const DARK_MQ = '(prefers-color-scheme: dark)'
const media = (): MediaQueryList | null => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_MQ) : null

let mode: SkyMode = 'auto'
let current: Sky = resolveSky('auto', 12, false)
let started = false
let timer = 0
const listeners = new Set<() => void>()

function sync(): void {
  const next = resolveSky(mode, new Date().getHours(), media()?.matches ?? false)
  const changed = next.mode !== current.mode || next.phase !== current.phase || next.theme !== current.theme
  if (changed) current = next
  applySky(current)
  if (changed) listeners.forEach(fn => fn())
}

/** 整点再看一次天色；切回标签页时立即校准 */
function tick(): void {
  sync()
  window.clearTimeout(timer)
  const next = new Date()
  next.setHours(next.getHours() + 1, 0, 1, 0)
  timer = window.setTimeout(tick, next.getTime() - Date.now())
}

export function startSky(): void {
  if (started || typeof window === 'undefined') return
  started = true
  mode = readMode()
  tick()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick() })
  media()?.addEventListener?.('change', sync)
  window.addEventListener('storage', e => { if (e.key === SKY_KEY) { mode = readMode(); sync() } })
}

type Origin = { x: number; y: number }
type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void> } }

/** 换天色。给了起点就从那里把新的天色铺开；浏览器不支持或用户要求少动效时直接换 */
export function setSkyMode(next: SkyMode, origin?: Origin): void {
  const update = () => { mode = next; writeMode(next); sync() }
  const doc = document as TransitionDocument
  const calm = typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!origin || calm || !doc.startViewTransition) { update(); return }
  const { x, y } = origin
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  document.documentElement.classList.add('sky-turning')
  doc.startViewTransition(update).ready.then(() => {
    const turn = document.documentElement.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 520, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
    )
    return turn.finished
  }).catch(() => {}).finally(() => document.documentElement.classList.remove('sky-turning'))
}

const subscribe = (fn: () => void): (() => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const snapshot = (): Sky => current

export function useSky(): Sky {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** 画布图表在换天色后重画时用：当前主题 */
export const useThemeName = (): Sky['theme'] => useSky().theme

/** 测试用 */
export function resetSkyForTests(): void {
  started = false
  mode = 'auto'
  current = resolveSky('auto', 12, false)
  window.clearTimeout(timer)
}
