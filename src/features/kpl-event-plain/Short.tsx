import React, { useState } from 'react'
import { usePreview } from '../../hooks/usePreview'
import '../../styles/kpl-event-plain.css'

/**
 * 长列表 / 长表格：手机上先露前 6 条；电脑上 30 条以内全部显示，更长的先露 20 条。「再看 N 条」展开。
 * 只用样式藏起来：所有行都还在页面里，表头排序、筛选照旧对全部数据起作用。
 */
export default function Short({ total, unit = '条', children }: { total: number; unit?: string; children: React.ReactNode }): JSX.Element {
  const [all, setAll] = useState(false)
  const size = usePreview(total, 6)
  return (
    <div className="kep-short" data-short={all || total <= size ? undefined : ''}>
      {children}
      {total > size && <button type="button" className="kep-more" aria-expanded={all} onClick={() => setAll(v => !v)}>{all ? '收起' : `再看 ${total - size} ${unit}`}</button>}
    </div>
  )
}
