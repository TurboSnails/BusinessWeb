// 「我的持仓」标签里的一节：一行标题加一句由真实数据得出的结论，点开是完整内容。
// 展开状态交给浏览器管；带锚点进入时由 OwnerPortfolioView 直接展开。
import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'

export function OwnerFold({ id, title, icon, note, className, detailsId, defaultOpen = false, testId, children }: {
  /** 标题的 id，同时是站内链接的锚点 */
  id: string
  title: string
  icon?: React.ReactNode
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
  return (
    <section className={'hf-fold' + (className ? ' ' + className : '')} aria-labelledby={id} data-testid={testId}>
      <details id={detailsId} open={initial || undefined}>
        <summary className="summary-plain">
          <h2 id={id}>{icon}{title}</h2>
          <span className="hf-fold__note">{note}</span>
          <ChevronRight className="rf-chevron" aria-hidden="true" size={16} />
        </summary>
        <div className="hf-fold__body">{children}</div>
      </details>
    </section>
  )
}
