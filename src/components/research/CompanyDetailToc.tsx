import React, { useEffect, useState } from 'react'

/** `level: 'group'` 为分组标题；`group` 为所属分组 id。不带这两项时就是平铺目录。 */
export type TocItem = { id: string; label: string; level?: 'group'; group?: string }

function preferReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function scrollToId(id: string): void {
  const el = document.getElementById(id)
  if (!el) return
  el.scrollIntoView({ behavior: preferReducedMotion() ? 'auto' : 'smooth', block: 'start' })
}

export function CompanyDetailToc({ items, root, currentGroup, onJump = scrollToId }: {
  items: TocItem[]
  root?: HTMLElement | null
  /** 当前显示的标签；高亮项不在其中时只高亮这一组 */
  currentGroup?: string
  /** 页面有标签和折叠时由页面负责切换与定位 */
  onJump?: (id: string) => void
}): JSX.Element | null {
  const leaves = items.filter(i => i.level !== 'group')
  const [seen, setActive] = useState<string>(leaves[0]?.id ?? '')

  useEffect(() => {
    if (!items.length) return
    // 分组容器包着所有子项，观察它会抢走高亮；只观察子项，分组高亮由子项推出
    const nodes = items.filter(i => i.level !== 'group').map(i => document.getElementById(i.id)).filter((n): n is HTMLElement => !!n)
    if (!nodes.length) return
    if (typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(e => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target?.id) setActive(visible[0].target.id)
      },
      { root: null, rootMargin: '-20% 0px -55% 0px', threshold: [0, 0.25, 0.5, 1] },
    )
    nodes.forEach(n => obs.observe(n))
    return () => obs.disconnect()
  }, [items, root])

  if (!items.length) return null

  const seenGroup = items.find(i => i.id === seen)?.group
  const active = currentGroup && seenGroup !== currentGroup ? '' : seen
  const activeGroup = currentGroup ?? seenGroup
  const link = (item: TocItem, on: boolean): JSX.Element => (
    <a
      href={`#${item.id}`}
      className={`${item.level === 'group' ? 'cd-toc__link cd-toc__link--group' : 'cd-toc__link'}${on ? ' is-active' : ''}`}
      aria-current={on && item.level !== 'group' ? 'location' : undefined}
      onClick={e => {
        e.preventDefault()
        onJump(item.id)
        setActive(item.level === 'group' ? (leaves.find(l => l.group === item.id)?.id ?? seen) : item.id)
        // 窄屏目录是折叠面板：跳转后收起，避免挡住正文
        e.currentTarget.closest('details')?.removeAttribute('open')
      }}
    >
      {item.label}
    </a>
  )
  const groups = items.filter(i => i.level === 'group')
  const groupIds = new Set(groups.map(g => g.id))
  const loose = leaves.filter(i => !i.group || !groupIds.has(i.group))
  const list = (
    <ul className="cd-toc__list">
      {groups.map(g => (
        <li key={g.id} className="cd-toc__group">
          {link(g, activeGroup === g.id)}
          <ul className="cd-toc__sub">
            {leaves.filter(i => i.group === g.id).map(i => <li key={i.id}>{link(i, active === i.id)}</li>)}
          </ul>
        </li>
      ))}
      {loose.map(i => <li key={i.id}>{link(i, active === i.id)}</li>)}
    </ul>
  )

  return (
    <>
      <nav className="cd-toc cd-toc--desktop" aria-label="本页目录">
        <p className="cd-toc__heading">本页目录</p>
        {list}
      </nav>
      <details className="cd-toc cd-toc--mobile">
        <summary className="cd-toc__summary summary-plain">本页目录</summary>
        <nav aria-label="本页目录">{list}</nav>
      </details>
    </>
  )
}

/** 从内容根节点收集带 id 的卡片标题，供目录使用；`[data-cd-group]` 为分组，其下卡片归入该分组。 */
export function collectTocItems(root: HTMLElement | null): TocItem[] {
  if (!root) return []
  const cards = [...root.querySelectorAll<HTMLElement>('.ui-card[id], section[id], article[id], [data-cd-title][id]')]
  const out: TocItem[] = []
  const seen = new Set<string>()
  for (const card of cards) {
    const id = card.id
    if (!id || seen.has(id)) continue
    const isGroup = card.hasAttribute('data-cd-group')
    const title = card.getAttribute('data-cd-title')?.trim()
      || card.querySelector(':scope > .ui-card__head h2, :scope > h2, h2')?.textContent?.trim()
      || card.getAttribute('aria-label')?.trim()
    if (!title) continue
    seen.add(id)
    if (isGroup) {
      out.push({ id, label: title, level: 'group' })
      continue
    }
    // 常驻在标签上方的卡片用 data-cd-in 标明归属哪一组
    const group = card.getAttribute('data-cd-in') ?? card.parentElement?.closest<HTMLElement>('[data-cd-group][id]')?.id
    out.push(group ? { id, label: title, group } : { id, label: title })
  }
  // 没有任何子项的分组不进目录（避免死链接）
  const used = new Set(out.map(i => i.group).filter(Boolean))
  return out.filter(i => i.level !== 'group' || used.has(i.id))
}
