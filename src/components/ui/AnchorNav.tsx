import React, { useEffect, useRef, useState } from 'react'
import { scrollChildIntoViewX } from '../../hooks/useOverflowFade'

export interface AnchorNavItem {
  readonly id: string
  readonly label: string
}

/** 区块顶边越过「吸顶导航下沿 + 容差」才算进入；容差覆盖 scroll-margin-top 比导航略高的落点 */
export const ANCHOR_SLACK_PX = 24

/**
 * 以吸顶导航下沿为基准：哪个区块顶边最后越过这条线，就高亮哪个。
 * 尚未越过任何区块时高亮第一项。
 */
export function activeSectionFromTops(
  sectionTops: number[],
  ids: readonly string[],
  navBottom: number,
): string {
  if (!ids.length) return ''
  let active = ids[0]
  for (let i = 0; i < sectionTops.length; i++) {
    if (sectionTops[i] <= navBottom + 1) active = ids[i]
  }
  return active
}

/**
 * 量取各区块位置并决定高亮项。
 * - 基准线 = 导航下沿与区块 scroll-margin-top 中较大者 + 容差：点锚点跳转后，落点正好算「已越过」。
 * - 滚到页底时，最后一个区块即便很短、顶边到不了基准线，只要已露出就高亮它。
 */
export function measureActiveSection(ids: readonly string[], nav: HTMLElement | null): string {
  const navBottom = nav ? nav.getBoundingClientRect().bottom : 0
  const els = ids.map(id => document.getElementById(id))
  const tops = els.map(el => {
    if (!el) return Number.POSITIVE_INFINITY
    const margin = Number.parseFloat(getComputedStyle(el).scrollMarginTop) || 0
    // 把「越过 max(导航下沿, scroll-margin) + 容差」统一折算成越过 navBottom
    const line = Math.max(navBottom, margin) + ANCHOR_SLACK_PX
    return el.getBoundingClientRect().top - (line - navBottom)
  })
  let active = activeSectionFromTops(tops, ids, navBottom)

  const doc = document.documentElement
  const atBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 2
  const lastEl = els[els.length - 1]
  if (atBottom && lastEl && window.scrollY > 0) {
    const lastTop = lastEl.getBoundingClientRect().top
    if (lastTop < window.innerHeight) active = ids[ids.length - 1]
  }
  return active
}

interface AnchorNavProps {
  items: readonly AnchorNavItem[]
  /** 无障碍名称，默认「页内导航」 */
  label?: string
  /**
   * 类名前缀：生成 `${prefix}` / `${prefix}__scroll` / `${prefix}__link`，
   * 让各页沿用已有样式（如 cs-toc、mr-toc、mp-toc）。
   */
  classPrefix?: string
  'data-testid'?: string
}

/**
 * 吸顶的页内锚点导航：滚动时高亮当前区块，并把高亮项横向滚进可视区（窄屏横条不会把它藏在屏外）。
 */
export default function AnchorNav({
  items,
  label = '页内导航',
  classPrefix = 'anchor-nav',
  'data-testid': testId,
}: AnchorNavProps): JSX.Element {
  const [active, setActive] = useState<string>(items[0]?.id ?? '')
  const navRef = useRef<HTMLElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const ids = items.map(item => item.id).join('|')

  useEffect(() => {
    const idList = ids ? ids.split('|') : []
    let frame = 0
    const sync = (): void => {
      frame = 0
      setActive(measureActiveSection(idList, navRef.current))
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    sync()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [ids])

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
