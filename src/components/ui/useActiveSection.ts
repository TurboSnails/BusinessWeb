import { useEffect, useState, type RefObject } from 'react'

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
 *   不传导航（侧栏目录、浮动目录按钮）时只看 scroll-margin-top。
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

/**
 * 跟踪当前阅读到的区块 id：滚动、缩放时按帧节流重新量取。
 * @param ids 区块元素 id，按页面顺序
 * @param navRef 吸顶横条导航（以其下沿为基准线）；侧栏或浮动目录不传
 */
export function useActiveSection(ids: readonly string[], navRef?: RefObject<HTMLElement | null>): string {
  const [active, setActive] = useState<string>(ids[0] ?? '')
  const key = ids.join('|')

  useEffect(() => {
    const idList = key ? key.split('|') : []
    let frame = 0
    const sync = (): void => {
      frame = 0
      setActive(measureActiveSection(idList, navRef?.current ?? null))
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
  }, [key, navRef])

  return active
}
