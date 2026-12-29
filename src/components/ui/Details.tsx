import React, { forwardRef } from 'react'
import { useWideOpen } from '../../hooks/useWideOpen'

/**
 * Details -- 直接替换原生 `<details>`：手机上收着，电脑上铺开，读者自己收起过的会记住。
 *
 * 正文用它；来源、算法、旧记录这类备查内容继续用 `<details>`，两种屏幕都收着。
 *
 * @param foldId 本页里不重复的名字，用来记住读者的选择
 * @param open   不分屏幕都要打开
 */
export const Details = forwardRef<HTMLDetailsElement, React.ComponentPropsWithoutRef<'details'> & { foldId: string }>(function Details({ foldId, open: base, onClick, ...rest }, ref) {
  const fold = useWideOpen(foldId, base)
  return <details {...rest} ref={ref} open={fold.open} onClick={e => { onClick?.(e); fold.onClick(e) }} />
})
