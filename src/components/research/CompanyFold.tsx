// 公司页的可展开行：标题行写结论或关键数字，展开后是原卡片的全部内容。
import React from 'react'
import { ChevronRight, type LucideIcon } from 'lucide-react'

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

export default function CompanyFold({ title, summary, icon, defaultOpen = false, onOpen, children }: {
  title: React.ReactNode
  summary?: React.ReactNode
  icon: LucideIcon
  defaultOpen?: boolean
  /** 展开或收起时回调，供展开后才取数的内容使用 */
  onOpen?: (open: boolean) => void
  children: React.ReactNode
}): JSX.Element {
  return (
    <details className="rf-panel rf-fold cd-fold" open={defaultOpen} onToggle={onOpen && (e => onOpen(e.currentTarget.open))}>
      <FoldSummary title={title} summary={summary} icon={icon} />
      <div className="rf-fold__body">{children}</div>
    </details>
  )
}
