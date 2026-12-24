import React from 'react'

/** 细节默认收起，标题写清里面是什么 */
export default function More({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <details className="st-more">
      <summary>{title}</summary>
      <div className="st-more__body">{children}</div>
    </details>
  )
}
