import React from 'react'
import PlainFold from '../../components/PlainFold'

/** 两个市场情绪页的一块：先说一句结果，下面是原来卡片里的全部内容 */
export default function MoodFold({ id, title, plain, actions, description, defaultOpen, note, half, children }: {
  id: string
  title: string
  plain: string
  actions?: React.ReactNode
  description?: React.ReactNode
  defaultOpen?: boolean
  note?: boolean
  half?: boolean
  children: React.ReactNode
}): JSX.Element {
  return (
    <PlainFold id={id} title={title} plain={plain} defaultOpen={defaultOpen} note={note} half={half}>
      <div className="mm-card">
        {actions && <div className="mm-fold__actions">{actions}</div>}
        {description && <p className="ui-card__desc">{description}</p>}
        {children}
      </div>
    </PlainFold>
  )
}
