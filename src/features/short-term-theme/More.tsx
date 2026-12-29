import React from 'react'
import { Details } from '../../components/ui/Details'

/** 细节默认收起，标题写清里面是什么。给了 foldId 的是当天要看的内容，电脑上直接铺开 */
export default function More({ title, foldId, children }: { title: string; foldId?: string; children: React.ReactNode }): JSX.Element {
  const inner = <><summary>{title}</summary><div className="st-more__body">{children}</div></>
  return foldId ? <Details foldId={foldId} className="st-more">{inner}</Details> : <details className="st-more">{inner}</details>
}
