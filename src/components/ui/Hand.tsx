import React from 'react'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

export type SealTone = 'pass' | 'partial' | 'fail' | 'note'

/** 研究结论印章：通过盖朱砂红，部分成立赭石，不通过墨灰，记录类淡墨。只是外观，文字照原样传进来 */
export function Seal({ tone, children, className }: { tone: SealTone; children: React.ReactNode; className?: string }): JSX.Element {
  return <span className={cx('seal', `seal--${tone}`, className)}>{children}</span>
}

/** 页边批注：楷体、左侧一道墨线，像作者在书页边上写的一句话 */
export function Note({ children, className, label = '作者批注' }: { children: React.ReactNode; className?: string; label?: string }): JSX.Element {
  return (
    <aside className={cx('hand-note', className)} aria-label={label}>
      {children}
    </aside>
  )
}

/** 落款：「—— Live · 12 月 8 日」 */
export function Signature({ children, className }: { children?: React.ReactNode; className?: string }): JSX.Element {
  return <p className={cx('hand-sign', className)}>—— Live{children ? <> · {children}</> : null}</p>
}
