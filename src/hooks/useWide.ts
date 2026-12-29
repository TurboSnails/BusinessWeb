import { useSyncExternalStore } from 'react'
import { MQ } from '../styles/breakpoints'

const query = (): MediaQueryList | null =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(MQ.lg) : null

const subscribe = (notify: () => void): (() => void) => {
  const mql = query()
  mql?.addEventListener?.('change', notify)
  return () => mql?.removeEventListener?.('change', notify)
}

/** 电脑宽度（1024px 起）：内容直接铺开，不用逐块点开 */
export const isWide = (): boolean => query()?.matches === true

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, isWide, () => false)
}
