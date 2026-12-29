// 「我的持仓」标签里的一节：一行标题加一句由真实数据得出的结论，下面是完整内容；电脑上铺开，手机上收着。
// 展开状态交给浏览器管；带锚点进入时由 OwnerPortfolioView 直接展开。
import React, { useState } from 'react'
import { useWideOpen } from '../../../hooks/useWideOpen'
import { ChevronRight, type LucideIcon } from 'lucide-react'

export function OwnerFold({ id, title, icon: Icon, note, className, detailsId, defaultOpen = false, testId, children }: {
  /** 标题的 id，同时是站内链接的锚点 */
  id: string
  title: string
  icon: LucideIcon
  /** 一句结论；没有数据时写明原因 */
  note: React.ReactNode
  className?: string
  /** 个别旧锚点落在折叠本身上 */
  detailsId?: string
  defaultOpen?: boolean
  testId?: string
  children: React.ReactNode
}): JSX.Element {
  const [initial] = useState(defaultOpen)
  const fold = useWideOpen(id, initial)
  return (
    <section className={className} aria-labelledby={id} data-testid={testId}>
      <details id={detailsId} className="rf-panel rf-fold" open={fold.open || undefined} onClick={fold.onClick}>
        <summary className="summary-plain">
          <span className="rf-mono" aria-hidden="true"><Icon className="rf-icon" /></span>
          <div>
            <h2 id={id}>{title}</h2>
            <span className="rf-sub hf-fold__note">{note}</span>
          </div>
          <ChevronRight className="rf-chevron" aria-hidden="true" size={16} />
        </summary>
        <div className="rf-fold__body">{children}</div>
      </details>
    </section>
  )
}
