import React from 'react'

/**
 * 栏目扉页：替换 `.hub-cover` 深色色块。
 * 输出 `<header className="wen-masthead">`，含 h1 + 栏目印 + 引言 + 可选批注 + children。
 */
export function Masthead({
  title,
  stamp,
  lead,
  note,
  children,
  className,
}: {
  /** 页面主标题（h1 文案） */
  title: string
  /** 栏目印文字（两字竖排，如「守正」「试作」） */
  stamp: string
  /** 引言：一句话 */
  lead: string
  /** 右侧批注（楷体），可选 */
  note?: React.ReactNode
  /** 扉页内的附加内容，如统计行、页内目录 */
  children?: React.ReactNode
  className?: string
}): JSX.Element {
  return (
    <header className={className ? `wen-masthead ${className}` : 'wen-masthead'}>
      <div>
        <h1>
          {title}
          <span className="wen-stamp" aria-hidden="true">{stamp}</span>
        </h1>
        <p className="wen-masthead__lead">{lead}</p>
      </div>
      {note && <aside className="wen-masthead__note" aria-label="作者批注">{note}</aside>}
      {children && <div className="wen-masthead__extra">{children}</div>}
    </header>
  )
}
