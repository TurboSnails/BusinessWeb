import React, { useEffect, useRef } from 'react'
import { scrollChildIntoViewX } from '../../hooks/useOverflowFade'
import { useActiveSection } from './useActiveSection'

export interface AnchorNavItem {
  readonly id: string
  readonly label: string
}

export { ANCHOR_SLACK_PX, activeSectionFromTops, measureActiveSection } from './useActiveSection'

interface AnchorNavProps {
  items: readonly AnchorNavItem[]
  /** 无障碍名称，默认「页内导航」 */
  label?: string
  /**
   * 类名前缀：生成 `${prefix}` / `${prefix}__scroll` / `${prefix}__link`，
   * 让各页沿用已有样式（如 cs-toc、mr-toc、mp-toc）。
   */
  classPrefix?: string
  /** 让带查询参数的页面通过路由定位，保留原生新窗口与复制链接行为。 */
  onNavigate?: (id: string) => void
  'data-testid'?: string
}

/**
 * 吸顶的页内锚点导航：滚动时高亮当前区块，并把高亮项横向滚进可视区（窄屏横条不会把它藏在屏外）。
 */
export default function AnchorNav({
  items,
  label = '页内导航',
  classPrefix = 'anchor-nav',
  onNavigate,
  'data-testid': testId,
}: AnchorNavProps): JSX.Element {
  const navRef = useRef<HTMLElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const active = useActiveSection(items.map(item => item.id), navRef)

  // 高亮项变化时只滚横条，不带动整页纵向滚动
  useEffect(() => {
    const container = scrollRef.current
    const child = container?.querySelector<HTMLElement>('[aria-current="location"]')
    if (container && child) scrollChildIntoViewX(container, child)
  }, [active])

  return (
    <nav className={classPrefix} aria-label={label} ref={navRef} data-testid={testId}>
      <div className={`${classPrefix}__scroll`} ref={scrollRef}>
        {items.map(({ id, label: text }) => (
          <a
            key={id}
            href={`#${id}`}
            onClick={event => {
              if (!onNavigate || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              onNavigate(id)
            }}
            className={`${classPrefix}__link${active === id ? ' is-active' : ''}`}
            aria-current={active === id ? 'location' : undefined}
          >
            {text}
          </a>
        ))}
      </div>
    </nav>
  )
}
