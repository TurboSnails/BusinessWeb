// 公司页的一块：标题行写结论或关键数字，下面是原卡片的全部内容；电脑上铺开，手机上收着。
import React from 'react'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { useWideOpen } from '../../hooks/useWideOpen'

export function FoldSummary({ title, summary, icon: Icon }: { title: React.ReactNode; summary?: React.ReactNode; icon: LucideIcon }): JSX.Element {
  return (
    <summary className="summary-plain">
      <span className="rf-mono" aria-hidden="true"><Icon className="rf-icon" /></span>
      <span className="cd-fold__text">
        <b>{title}</b>
        {summary && <span className="cd-fold__sum">{summary}</span>}
      </span>
      <ChevronRight className="rf-chevron" size={16} aria-hidden="true" />
    </summary>
  )
}

export default function CompanyFold({ title, summary, icon, defaultOpen = false, foldId, onOpen, children }: {
  title: React.ReactNode
  summary?: React.ReactNode
  icon: LucideIcon
  defaultOpen?: boolean
  /** 本页里不重复的名字，用来记住读者收起过哪几块 */
  foldId: string
  /** 展开或收起时回调，供展开后才取数的内容使用 */
  onOpen?: (open: boolean) => void
  children: React.ReactNode
}): JSX.Element {
  const fold = useWideOpen(foldId, defaultOpen)
  return (
    <details className="rf-panel rf-fold cd-fold" open={fold.open} onClick={fold.onClick} onToggle={onOpen && (e => onOpen(e.currentTarget.open))}>
      <FoldSummary title={title} summary={summary} icon={icon} />
      <div className="rf-fold__body">{children}</div>
    </details>
  )
}
