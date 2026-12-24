import type { CSSProperties } from 'react'

/** 数据没到之前先按成品的大致高度占住位置（配合 .hold-height），到了以后下面的内容不会被顶走 */
export const hold = (mobile: number, desktop: number): CSSProperties =>
  ({ '--hold-m': `${mobile}px`, '--hold-d': `${desktop}px` }) as CSSProperties
