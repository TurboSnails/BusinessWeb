import React, { useEffect, useId, useState } from 'react'
import type { TabItem } from '../ui/PageTabs'
import './groupedPageTabs.css'

/**
 * 开盘啦、同花顺、今天几星共用的分组页签（不改公共 PageTabs）。
 * 窄屏：第一行直接列出全部分组，点哪组下面就只列那组的页签，390px 首屏即可到任意一组；
 *       当前页所在的分组始终带标记，翻看别的分组不会丢掉「当前在哪」。
 * 宽屏：分组不多（≤4）时各组并排、组名在前，一条看全；分组多（>4，如产业格局 7 组）时
 *       保持「分组行 + 当前组页签」两层，不展开成多行吸顶条。
 * 页签文字用 shortLabel（没有则 label），全名放 aria-label / title，读屏与按名查找仍是全名。
 * 页签仍是 role="tab" 的按钮，按顺序可全部 Tab 到；组内 ← → Home End 移动焦点，回车或空格选中。
 */
export default function GroupedPageTabs<T extends string>({ items, value, onChange, label }: {
  items: TabItem<NoInfer<T>>[]
  value: T
  onChange(id: NoInfer<T>): void
  label: string
}): JSX.Element {
  const baseId = useId()
  const groups: { name: string; items: TabItem<T>[] }[] = []
  for (const item of items) {
    const name = item.group ?? ''
    const last = groups[groups.length - 1]
    if (last && last.name === name) last.items.push(item)
    else groups.push({ name, items: [item] })
  }
  const activeGroup = groups.find(g => g.items.some(i => i.id === value))?.name ?? groups[0]?.name ?? ''
  // 窄屏下用户翻看的分组；换页后回到当前页所在分组
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => setPicked(null), [value])
  const open = picked ?? activeGroup
  const compact = groups.length > 4

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, group: TabItem<T>[]): void => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const at = group.findIndex(i => i.id === (e.currentTarget.dataset.id as T))
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? group.length - 1
      : (at + (e.key === 'ArrowRight' ? 1 : -1) + group.length) % group.length
    e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true })
  }

  return (
    <div className="gtabs" data-compact={compact || undefined}>
      <div className="gtabs__inner">
        {groups.length > 1 && (
          <div className="gtabs__groups" role="group" aria-label={`${label}分组`}>
            {groups.map(g => (
              <button
                key={g.name}
                type="button"
                className="gtabs__group-btn"
                aria-pressed={g.name === open}
                aria-controls={`${baseId}-${g.name}`}
                data-current={g.name === activeGroup || undefined}
                onClick={() => setPicked(g.name)}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
        <div className="gtabs__tabs" role="tablist" aria-label={label}>
          {groups.map(g => (
            <div key={g.name} id={`${baseId}-${g.name}`} className="gtabs__set" role="presentation" data-open={g.name === open || undefined}>
              {g.name && <span className="gtabs__label" aria-hidden="true">{g.name}</span>}
              {g.items.map(item => {
                const active = item.id === value
                const text = item.shortLabel ?? item.label
                const fullName = text !== item.label ? item.label : undefined
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    data-id={item.id}
                    aria-selected={active}
                    aria-label={fullName}
                    title={fullName}
                    className={active ? 'gtabs__tab is-active' : 'gtabs__tab'}
                    onClick={() => onChange(item.id)}
                    onKeyDown={e => onKeyDown(e, g.items)}
                  >
                    {text}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
