import React, { useState } from 'react'
import { ChevronDown } from 'lucide-react'

/** 打开某一块（页内导航、证据跳转用）；不是折叠块就什么也不做 */
export function openFold(id: string): void {
  const details = document.getElementById(id)?.querySelector<HTMLDetailsElement>(':scope > details.mm-fold')
  if (details) details.open = true
}

/** 收起来的一块：标题下面先用一句大白话说结果，点开才看数字。网址带 #id 时直接打开。 */
export default function OverviewFold({ id, title, plain, className, children }: {
  id: string
  title: string
  plain: string
  className?: string
  children: React.ReactNode
}): JSX.Element {
  const [initialOpen] = useState(() => window.location.hash === `#${id}`)
  return (
    <section id={id} className={`mm-foldwrap ${className ?? ''}`.trim()} aria-labelledby={`${id}-title`}>
      <details className="mm-fold" open={initialOpen}>
        <summary className="summary-plain mm-fold__summary">
          <h2 id={`${id}-title`}>{title}</h2>
          <span className="mm-fold__plain">{plain}</span>
          <ChevronDown className="mm-fold__icon" size={18} strokeWidth={2} aria-hidden="true" />
        </summary>
        <div className="mm-fold__body">{children}</div>
      </details>
    </section>
  )
}
