import React, { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ChevronDown, ListTree } from 'lucide-react'
import { useStickyTabOffset } from './invest-trail/useStickyTabOffset'
import { useActiveSection } from './ui/useActiveSection'
import '../styles/investment-outline.css'

export interface TocEntry {
  id: string
  text: string
  level: 2 | 3
}

/** 读一次正文里的 h2/h3，给没有 id 的标题补上稳定 id；只在内容变化时调用，不监听整页变动 */
export function collectHeadings(root: HTMLElement, prefix = 'sec'): TocEntry[] {
  const entries: TocEntry[] = []
  root.querySelectorAll<HTMLElement>('h2, h3').forEach((el, i) => {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text || el.closest('details:not([open])')) return
    if (!el.id) el.id = `${prefix}-${i}`
    entries.push({ id: el.id, text, level: el.tagName === 'H3' ? 3 : 2 })
  })
  return entries
}

/** 章节够多才值得出现：以 h2 计，没有 h2 时按 h3 计 */
export function enoughSections(entries: readonly TocEntry[], min: number): boolean {
  const h2 = entries.filter(e => e.level === 2).length
  return (h2 || entries.length) >= min
}

function TocList({ entries, active, onPick }: { entries: TocEntry[]; active: string; onPick: () => void }): JSX.Element {
  const ref = useRef<HTMLOListElement | null>(null)
  useLayoutEffect(() => {
    const list = ref.current
    const current = list?.querySelector('[aria-current]')
    if (list && current) list.scrollTop = current.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3
  }, [])
  // 目录保持展开时，高亮项跟着正文变化：只改列表自身的 scrollTop，不触发页面滚动。
  useEffect(() => {
    const list = ref.current
    const current = list?.querySelector('[aria-current]')
    if (!list || !current) return
    const lr = list.getBoundingClientRect()
    const cr = current.getBoundingClientRect()
    if (cr.top < lr.top) list.scrollTop -= lr.top - cr.top
    else if (cr.bottom > lr.bottom) list.scrollTop += cr.bottom - lr.bottom
  }, [active])
  return (
    <ol className="invest-toc__list" ref={ref}>
      {entries.map(e => (
        <li key={e.id} className={`invest-toc__item invest-toc__item--l${e.level}`}>
          <a
            href={`#${e.id}`}
            aria-current={active === e.id ? 'location' : undefined}
            className={active === e.id ? 'is-active' : undefined}
            onClick={event => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              onPick()
              const heading = document.getElementById(e.id)
              if (heading) {
                heading.tabIndex = -1
                heading.focus({ preventScroll: true })
              }
            }}
          >
            {e.text}
          </a>
        </li>
      ))}
    </ol>
  )
}

/**
 * 长文目录停在页面页签下方。目录浮层不改变正文布局，收起时保留当前章节和阅读位置。
 */
export default function InvestmentPageToc({ root, watch, min = 4, label = '本页目录', prefix = 'sec' }: {
  root: RefObject<HTMLElement | null>
  /** 正文变化的标记（如加载完成后的文本）；变化时重新读取标题 */
  watch?: unknown
  min?: number
  label?: string
  prefix?: string
}): JSX.Element | null {
  const [entries, setEntries] = useState<TocEntry[]>([])
  const [open, setOpen] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)
  useStickyTabOffset(details, entries.length)
  const active = useActiveSection(entries.map(e => e.id))
  const at = Math.max(0, entries.findIndex(e => e.id === active))

  // 正文是后面的兄弟节点，首次 layout effect 时它的 ref 尚未绑定。
  useEffect(() => {
    const el = root.current
    setOpen(false)
    setEntries(el ? collectHeadings(el, prefix) : [])
  }, [root, watch, prefix])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: Event) => {
      if (!details.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  if (!enoughSections(entries, min)) return null
  return (
    <details ref={details} className="invest-toc" open={open} onToggle={e => setOpen(e.currentTarget.open)}
      onKeyDown={e => {
        if (e.key !== 'Escape' || !open) return
        e.preventDefault()
        setOpen(false)
        details.current?.querySelector('summary')?.focus({ preventScroll: true })
      }}>
      <summary className="summary-plain">
        <ListTree size={16} aria-hidden="true" />
        <strong>{label}</strong>
        <span className="invest-toc__section">{entries[at]?.text}</span>
        <span className="invest-toc__pos">{at + 1} / {entries.length}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <nav aria-label={label}>
        {open && <TocList entries={entries} active={active} onPick={() => setOpen(false)} />}
      </nav>
    </details>
  )
}
