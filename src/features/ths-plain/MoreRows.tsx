import React, { useState } from 'react'
import '../../styles/ths-plain.css'

/** 长表格先露前 6 条（样式里写死），点「再看 N 条」全部展开。行都还在页面里，表格自己的排序照常 */
export const PREVIEW_ROWS = 6

export default function MoreRows({ total, unit = '条', children }: { total: number; unit?: string; children: React.ReactNode }): JSX.Element {
  const [all, setAll] = useState(false)
  if (total <= PREVIEW_ROWS) return <>{children}</>
  return (
    <div className={all ? 'tp-more' : 'tp-more is-clipped'}>
      {children}
      <button type="button" className="tp-more__btn" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${total - PREVIEW_ROWS} ${unit}`}</button>
    </div>
  )
}
