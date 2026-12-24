import React, { useEffect, useMemo, useRef } from 'react'
import { scrollChildIntoViewX } from '../hooks/useOverflowFade'
import { useActiveSection } from './ui/useActiveSection'
import '../styles/investment-outline.css'

export interface OutlineItem {
  readonly id: string
  readonly label: string
  /** 所属分组名；任何一项带 group 就按分组显示两层：上面是分组，下面是当前分组里的小节 */
  readonly group?: string
}

interface Props {
  label: string
  items: readonly OutlineItem[]
  /** 单个分组只有一节时不再重复显示第二行，默认 true */
  hideSingleChild?: boolean
}

interface GroupView {
  name: string
  items: OutlineItem[]
}

/** 按出现顺序归并分组；没写 group 的项各自成组（组名即标签），保持平铺目录的旧用法 */
export function groupOutline(items: readonly OutlineItem[]): GroupView[] {
  const groups: GroupView[] = []
  for (const item of items) {
    const name = item.group ?? item.label
    const found = item.group ? groups.find(g => g.name === name) : undefined
    if (found) found.items.push(item)
    else groups.push({ name, items: [item] })
  }
  return groups
}

/**
 * 投资页的页内目录：吸顶，滚动时标出当前段。
 * 带 group 的目录显示两层（分组 → 当前分组里的小节），窄屏只占两行；
 * 不带 group 时与旧版一样是一行平铺链接。链接一律是 #锚点，深链和折叠不受影响。
 */
export default function InvestmentOutline({ label, items, hideSingleChild = true }: Props): JSX.Element {
  const navRef = useRef<HTMLElement | null>(null)
  const rowRef = useRef<HTMLDivElement | null>(null)
  const groupRowRef = useRef<HTMLDivElement | null>(null)
  const ids = useMemo(() => items.map(i => i.id), [items])
  const active = useActiveSection(ids, navRef)
  const groups = useMemo(() => groupOutline(items), [items])
  const grouped = items.some(i => i.group)
  const activeGroup = groups.find(g => g.items.some(i => i.id === active)) ?? groups[0]

  useEffect(() => {
    for (const row of [rowRef.current, groupRowRef.current]) {
      const child = row?.querySelector<HTMLElement>('[aria-current="location"], [aria-current="true"]')
      if (row && child) scrollChildIntoViewX(row, child)
    }
  }, [active])

  const link = (item: OutlineItem, on: boolean, text = item.label): JSX.Element => (
    <a
      key={item.id}
      href={`#${item.id}`}
      onClick={event => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        // 同一个锚点再次点击不会触发 hashchange，定位前先展开目标。
        const target = document.getElementById(item.id)
        const fold = target instanceof HTMLDetailsElement ? target : target?.querySelector<HTMLDetailsElement>(':scope > details[data-outline-open]')
        if (fold) fold.open = true
      }}
      className={`invest-outline__link${on ? ' is-active' : ''}`}
      aria-current={on ? 'location' : undefined}
    >
      {text}
    </a>
  )

  if (!grouped) {
    return (
      <nav className="invest-outline" aria-label={label} ref={navRef}>
        <div className="invest-outline__scroll" ref={rowRef}>
          {items.map(i => link(i, active === i.id))}
        </div>
      </nav>
    )
  }

  const showChildren = activeGroup && (!hideSingleChild || activeGroup.items.length > 1)
  return (
    <nav className="invest-outline invest-outline--grouped" aria-label={label} ref={navRef}>
      <div className="invest-outline__scroll invest-outline__groups" ref={groupRowRef}>
        {groups.map(g => {
          const on = g === activeGroup
          return (
            <a
              key={g.name}
              href={`#${g.items[0].id}`}
              className={`invest-outline__link invest-outline__group${on ? ' is-active' : ''}`}
              aria-current={on ? 'true' : undefined}
            >
              {g.name}
            </a>
          )
        })}
      </div>
      {showChildren && (
        <div className="invest-outline__scroll invest-outline__children" ref={rowRef}>
          {activeGroup.items.map(i => link(i, active === i.id))}
        </div>
      )}
    </nav>
  )
}
