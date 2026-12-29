import React, { useState } from 'react'
import { usePreview } from '../../hooks/usePreview'
import '../../styles/ths-plain.css'

/** 长表格：手机上先露前 6 条，电脑上 30 条以内全部显示、更长的先露 20 条（条数样式里写死），点「再看 N 条」全部展开。行都还在页面里，表格自己的排序照常 */
export const PREVIEW_ROWS = 6

export default function MoreRows({ total, unit = '条', children }: { total: number; unit?: string; children: React.ReactNode }): JSX.Element {
  const [all, setAll] = useState(false)
  const size = usePreview(total, PREVIEW_ROWS)
  if (total <= size) return <>{children}</>
  return (
    <div className={all ? 'tp-more' : 'tp-more is-clipped'}>
      {children}
      <button type="button" className="tp-more__btn" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${total - size} ${unit}`}</button>
    </div>
  )
}
