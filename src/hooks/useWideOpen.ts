import { useState, type MouseEvent } from 'react'
import { foldKey, saveFold, savedFold } from '../utils/foldMemory'
import { useWide } from './useWide'

/**
 * 折叠块在电脑上默认铺开，手机上仍然收着；读者自己点过的以读者为准。
 * @param id   这一块在本页里的名字，用来记住读者的选择
 * @param base 不分屏幕都要打开（例如正在搜索）
 * @param note 来源、口径、算法这类备查说明：电脑上也收着
 * @returns onClick 挂在 `<details>` 上，点到它自己的标题行时记下读者的选择
 */
export function useWideOpen(id: string, base = false, note = false): { open: boolean; onClick: (e: MouseEvent<HTMLDetailsElement>) => void } {
  const wide = useWide()
  const [saved] = useState(() => savedFold(foldKey(id)))
  return {
    open: base || (wide && (saved ?? !note)),
    onClick: e => {
      const details = e.currentTarget
      const summary = e.target instanceof Element ? e.target.closest('summary') : null
      if (wide && !e.defaultPrevented && summary?.parentElement === details) saveFold(foldKey(id), !details.open)
    },
  }
}
