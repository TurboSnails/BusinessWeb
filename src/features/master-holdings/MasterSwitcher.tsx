import React, { useEffect, useRef } from 'react'
import { scrollChildIntoViewX, useOverflowFade } from '../../hooks/useOverflowFade'
import { Avatar, GROUP_LABEL } from './MasterHero'
import { shortName } from './profiles'
import type { MasterEntry } from './types'

function GroupRow({ group, masters, current, onSelect }: {
  group: MasterEntry['group']
  masters: MasterEntry[]
  current: string
  onSelect(slug: string): void
}): JSX.Element | null {
  const fade = useOverflowFade<HTMLUListElement>()
  const listRef = useRef<HTMLUListElement | null>(null)
  useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (list && active) scrollChildIntoViewX(list, active)
  }, [current])
  if (!masters.length) return null
  return (
    <div className="mh-switch-row">
      <span className="mh-switch-row__label">{GROUP_LABEL[group]}</span>
      <ul
        className="mh-switch-row__list"
        aria-label={`${GROUP_LABEL[group]}大师`}
        ref={node => { listRef.current = node; fade.ref(node) }}
      >
        {masters.map(m => (
          <li key={m.slug}>
            <button
              type="button"
              className={`mh-person${m.slug === current ? ' is-current' : ''}`}
              aria-current={m.slug === current ? 'true' : undefined}
              aria-label={`${m.name}（${GROUP_LABEL[m.group]}）`}
              onClick={() => onSelect(m.slug)}
            >
              <Avatar slug={m.slug} name={m.name} group={m.group} size="sm" />
              <span>{shortName(m.slug, m.name)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 单人视图顶部：返回总览、上一位 / 下一位、两行头像标签（价值组 / 宏观组） */
export default function MasterSwitcher({ masters, current, onSelect, onBack }: {
  masters: MasterEntry[]
  current: string
  onSelect(slug: string): void
  onBack(): void
}): JSX.Element {
  const order = [...masters.filter(m => m.group === 'value'), ...masters.filter(m => m.group === 'macro')]
  const index = Math.max(0, order.findIndex(m => m.slug === current))
  const prev = order[(index - 1 + order.length) % order.length]
  const next = order[(index + 1) % order.length]
  return (
    <nav className="mh-viewbar" aria-label="大师切换">
      <div className="mh-viewbar__top">
        <button type="button" className="mh-back" onClick={onBack}>← 返回大师持仓总览</button>
        {order.length > 1 && (
          <div className="mh-viewbar__step">
            <button type="button" className="mh-step" onClick={() => onSelect(prev.slug)} aria-label={`上一位：${prev.name}`}>‹ 上一位</button>
            <span className="mh-viewbar__pos">{index + 1} / {order.length}</span>
            <button type="button" className="mh-step" onClick={() => onSelect(next.slug)} aria-label={`下一位：${next.name}`}>下一位 ›</button>
          </div>
        )}
      </div>
      <GroupRow group="value" masters={order.filter(m => m.group === 'value')} current={current} onSelect={onSelect} />
      <GroupRow group="macro" masters={order.filter(m => m.group === 'macro')} current={current} onSelect={onSelect} />
    </nav>
  )
}
