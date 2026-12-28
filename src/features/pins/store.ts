import { useSyncExternalStore } from 'react'
import { findSearchablePage } from '../../data/siteMap'

/** 常用：访客自己收藏的页面，只存在本机。任何站内页面都能收，包括某一家公司、某一篇文章 */
export interface Pin { path: string; label: string }

export const PINS_KEY = 'live.pins.v1'
export const PIN_LIMIT = 12

const EMPTY: Pin[] = []
const isPin = (v: unknown): v is Pin => {
  const p = v as Pin | null
  return !!p && typeof p.path === 'string' && /^\/(?!\/)/.test(p.path) && typeof p.label === 'string' && p.label.trim() !== ''
}

function read(): Pin[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PINS_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return EMPTY
    const seen = new Set<string>()
    return parsed.filter(isPin).filter(p => !seen.has(p.path) && seen.add(p.path)).slice(0, PIN_LIMIT)
      .map(p => ({ path: p.path, label: p.label.slice(0, 40) }))
  } catch {
    return EMPTY
  }
}

let cache: { raw: string | null; pins: Pin[] } | null = null
function snapshot(): Pin[] {
  let raw: string | null = null
  try { raw = localStorage.getItem(PINS_KEY) } catch { /* 读不到就当没有 */ }
  if (!cache || cache.raw !== raw) cache = { raw, pins: raw ? read() : EMPTY }
  return cache.pins
}

const listeners = new Set<() => void>()
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn)
  const onStorage = (e: StorageEvent) => { if (e.key === PINS_KEY || e.key === null) fn() }
  window.addEventListener('storage', onStorage)
  return () => { listeners.delete(fn); window.removeEventListener('storage', onStorage) }
}

export const usePins = (): Pin[] => useSyncExternalStore(subscribe, snapshot, () => EMPTY)

function save(pins: Pin[]): boolean {
  try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)) } catch { return false }
  listeners.forEach(fn => fn())
  return true
}

export const removePin = (path: string): boolean => save(snapshot().filter(p => p.path !== path))

/** 收藏或取消；满了返回 'full'，存不了返回 'failed' */
export function togglePin(pin: Pin): 'added' | 'removed' | 'full' | 'failed' {
  const pins = snapshot()
  if (pins.some(p => p.path === pin.path)) return removePin(pin.path) ? 'removed' : 'failed'
  if (pins.length >= PIN_LIMIT) return 'full'
  return save([...pins, { path: pin.path, label: pin.label.trim().slice(0, 40) }]) ? 'added' : 'failed'
}

/** 收藏时用的名字：登记过的页面用站点地图里的短名，其余用浏览器标题去掉站名 */
export function pinLabel(path: string, title: string): string {
  return findSearchablePage(path)?.label ?? (title.split(/\s*[|｜]\s*/)[0].trim() || path)
}
