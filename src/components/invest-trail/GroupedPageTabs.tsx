import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import type { TabItem } from '../ui/PageTabs'
import { MQ } from '../../styles/breakpoints'
import './groupedPageTabs.css'

/**
 * 开盘啦、同花顺、今天几星共用的分组页签（不改公共 PageTabs）。
 * 窄屏：第一行直接列出全部分组，点哪组下面就只列那组的页签，390px 首屏即可到任意一组；
 *       当前页所在的分组始终带标记，翻看别的分组不会丢掉「当前在哪」。
 * 宽屏：分组不多（≤4）时各组并排、组名在前，一条看全；分组多（>4，如产业格局 7 组）时
 *       保持「分组行 + 当前组页签」两层，不展开成多行吸顶条。
 * 组里只有一个同名页签（如「总览」）时，点组名直接打开它，不再重复显示第二行。
 * 页签文字用 shortLabel（没有则 label），全名放 aria-label / title，读屏与按名查找仍是全名。
 * 与 PageTabs 一致，Tab 只停一次，方向键 / Home / End 在可见页签内切换并选中。
 */
export default function GroupedPageTabs<T extends string>({ items, value, onChange, label, restoreFocus }: {
  items: TabItem<NoInfer<T>>[]
  value: T
  onChange(id: NoInfer<T>, keyboard?: boolean): void
  restoreFocus?: boolean
  label: string
}): JSX.Element {
  const baseId = useId()
  const selected = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (restoreFocus) selected.current?.focus({ preventScroll: true })
  }, [restoreFocus, value])
  const groups: { name: string; items: TabItem<T>[] }[] = []
  for (const item of items) {
    const name = item.group ?? ''
    const group = groups.find(g => g.name === name)
    if (group) group.items.push(item)
    else groups.push({ name, items: [item] })
  }
  const soloOf = (g: { name: string; items: TabItem<T>[] }): TabItem<T> | null =>
    g.items.length === 1 && (g.items[0].shortLabel ?? g.items[0].label) === g.name ? g.items[0] : null
  const activeGroup = groups.find(g => g.items.some(i => i.id === value))?.name ?? groups[0]?.name ?? ''
  // 窄屏下用户翻看的分组；换页后回到当前页所在分组
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => setPicked(null), [value])
  const open = picked ?? activeGroup
  const compact = groups.length > 4
  // 预览其他组时当前选项仍在隐藏组内，给可见组的第一项留一个键盘入口。
  const tabStop = open === activeGroup ? value : groups.find(g => g.name === open)?.items[0]?.id
  useEffect(() => {
    if (!picked || compact) return
    const wide = window.matchMedia?.(MQ.md)
    const reset = () => setPicked(null)
    wide?.addEventListener?.('change', reset)
    return () => wide?.removeEventListener?.('change', reset)
  }, [picked, compact])

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, group: TabItem<T>[]): void => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const all = !compact && window.matchMedia?.(MQ.md).matches
    const visible = all ? groups.flatMap(g => g.items) : group
    const at = visible.findIndex(i => i.id === e.currentTarget.dataset.id)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? visible.length - 1
      : (at + (e.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length
    const row = all ? e.currentTarget.closest('[role="tablist"]') : e.currentTarget.parentElement
    row?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({ preventScroll: true })
    if (visible[next].id !== value) onChange(visible[next].id, true)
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
                onClick={event => {
                  setPicked(g.name)
                  const solo = soloOf(g)
                  if (solo && solo.id !== value) onChange(solo.id, event.detail === 0)
                }}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
        <div className="gtabs__tabs" role="tablist" aria-label={label}>
          {groups.map(g => (
            <div key={g.name} id={`${baseId}-${g.name}`} className="gtabs__set" role="presentation" data-open={g.name === open || undefined} data-solo={soloOf(g) ? true : undefined}>
              {g.name && <span className="gtabs__label" aria-hidden="true">{g.name}</span>}
              {g.items.map(item => {
                const active = item.id === value
                const text = item.shortLabel ?? item.label
                const fullName = text !== item.label ? item.label : undefined
                return (
                  <button
                    key={item.id}
                    ref={active ? selected : undefined}
                    type="button"
                    role="tab"
                    data-id={item.id}
                    tabIndex={item.id === tabStop ? 0 : -1}
                    aria-selected={active}
                    aria-label={fullName}
                    title={fullName}
                    className={active ? 'gtabs__tab is-active' : 'gtabs__tab'}
                    onClick={event => onChange(item.id, event.detail === 0)}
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

/** 行情页签各自是独立路由。仅在键盘触发的新导航中，将焦点交给重新挂载的选中项。 */
export function RoutedPageTabs<T extends string>({ label, items, value }: {
  label: string
  items: TabItem<T>[]
  value: T
}): JSX.Element {
  const navigate = useNavigate()
  const here = useLocation()
  const { state } = here
  const action = useNavigationType()
  const trim = (p: string): string => p.replace(/\/+$/, '') || '/'
  return <GroupedPageTabs label={label} items={items} value={value}
    restoreFocus={action === 'PUSH' && state?.focusMarketTab === value}
    onChange={(id, keyboard) => {
      // 已在同一地址（忽略尾部斜杠；basename 由路由剥离）时不再写入历史
      if (id === value && trim(here.pathname) === trim(id) && !here.search && !here.hash) return
      navigate(id, { state: keyboard ? { focusMarketTab: id } : null })
    }} />
}
