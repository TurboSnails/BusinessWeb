import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useActiveSection } from '../../components/ui/useActiveSection'
import './invest-depth.css'

export interface TocItem { id: string; label: string }
export interface TocGroup { name: string; items: TocItem[] }

/**
 * 目标本身折叠、藏在折叠块里、或整个小节就是一个 details 时展开它。
 * 只展开「章节容器」：小节里夹带的原文、历史价格等 details（与标题、正文并列）不动。
 */
export function openFoldFor(target: HTMLElement | null): void {
  if (!target) return
  for (let n: HTMLElement | null = target; n; n = n.parentElement) if (n instanceof HTMLDetailsElement) n.open = true
  const only = target.children.length === 1 ? target.firstElementChild : null
  if (only instanceof HTMLDetailsElement) only.open = true
}

/** 已在页面里的 id，按正文先后排；还没出现的先略过 */
export function inDocumentOrder(ids: readonly string[]): string[] {
  const present = ids.map(id => document.getElementById(id)).filter((el): el is HTMLElement => !!el)
  present.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  return present.map(el => el.id)
}

const hashTarget = (): HTMLElement | null => {
  const raw = window.location.hash.slice(1)
  if (!raw) return null
  try { return document.getElementById(decodeURIComponent(raw)) } catch { return null }
}

/**
 * 详情页的语义目录：按「结论 / 业务证据 / 风险反证 / 来源」分行，窄屏逐行排开、不横滑。
 * - 当前读到的小节带 aria-current；参与跟踪的 id 按正文实际顺序排（不是目录分组顺序）。
 * - 点目录、直接打开 #锚点、前进后退到锚点，都会先展开所在折叠小节再滚动；
 *   正文异步加载时由 watch 变化触发，等目标出现后才处理一次。
 * @param watch 正文是否就绪的标记（如报告加载状态）；变化时重新排序并补处理地址里的锚点
 */
export default function ReportToc({ groups, label = '报告目录', watch }: { groups: TocGroup[]; label?: string; watch?: unknown }): JSX.Element {
  const ids = useMemo(() => groups.flatMap(g => g.items.map(i => i.id)), [groups])
  const [order, setOrder] = useState<string[]>(ids)
  useLayoutEffect(() => {
    const found = inDocumentOrder(ids)
    const next = found.length ? found : ids
    setOrder(prev => (prev.join('|') === next.join('|') ? prev : next))
  }, [ids, watch])
  const active = useActiveSection(order)

  const handled = useRef('')
  useEffect(() => {
    const go = (force: boolean): void => {
      const hash = window.location.hash
      if (!hash || (!force && handled.current === hash)) return
      const el = hashTarget()
      if (!el) return
      handled.current = hash
      openFoldFor(el)
      el.scrollIntoView?.({ block: 'start' })
    }
    const onNav = (): void => { handled.current = ''; go(true) }
    go(false)
    window.addEventListener('hashchange', onNav)
    window.addEventListener('popstate', onNav)
    return () => { window.removeEventListener('hashchange', onNav); window.removeEventListener('popstate', onNav) }
  }, [watch])

  return (
    <nav className="idp-toc" aria-label={label}>
      {groups.map(g => (
        <div className="idp-toc__row" key={g.name} role="group" aria-label={g.name}>
          <span className="idp-toc__name" aria-hidden="true">{g.name}</span>
          <ul>
            {g.items.map(i => (
              <li key={i.id}>
                <a href={`#${i.id}`} aria-current={active === i.id ? 'location' : undefined}
                  onClick={() => openFoldFor(document.getElementById(i.id))}>{i.label}</a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}
