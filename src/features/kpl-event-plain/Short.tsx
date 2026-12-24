import React, { useState } from 'react'
import '../../styles/kpl-event-plain.css'

/**
 * 长列表 / 长表格先露前 6 条，「再看 N 条」展开。
 * 只用样式藏起来：所有行都还在页面里，表头排序、筛选照旧对全部数据起作用。
 */
export default function Short({ total, unit = '条', children }: { total: number; unit?: string; children: React.ReactNode }): JSX.Element {
  const [all, setAll] = useState(false)
  return (
    <div className="kep-short" data-short={all ? undefined : ''}>
      {children}
      {total > 6 && <button type="button" className="kep-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${total - 6} ${unit}`}</button>}
    </div>
  )
}
