import React from 'react'
import { ChevronDown } from 'lucide-react'

const cx = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')

/**
 * Fold -- 折叠块（`ss-fold`）。
 *
 * summary 自带行尾 Chevron 图标；加 `summary-plain` 退出全站统一箭头。
 *
 * @param summary   折叠条文字
 * @param children  折叠内容
 * @param className 额外类名
 */
export function Fold({ summary, children, className, id }: {
  summary: React.ReactNode
  children?: React.ReactNode
  className?: string
  /** 锚点 id（可选） */
  id?: string
}): JSX.Element {
  return (
    <details className={cx('ss-fold', className)} id={id}>
      <summary className="summary-plain">
        {summary} <ChevronDown size={14} aria-hidden="true" />
      </summary>
      {children}
    </details>
  )
}
