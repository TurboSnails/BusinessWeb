import React, { useEffect, useRef, useState, type RefObject } from 'react'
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

function TocList({ entries, onPick }: { entries: TocEntry[]; onPick: () => void }): JSX.Element {
  const ref = useRef<HTMLOListElement | null>(null)
  const active = useActiveSection(entries.map(e => e.id))
  return (
    <ol className="invest-toc__list" ref={ref}>
      {entries.map(e => (
        <li key={e.id} className={`invest-toc__item invest-toc__item--l${e.level}`}>
          <a
            href={`#${e.id}`}
            aria-current={active === e.id ? 'location' : undefined}
            className={active === e.id ? 'is-active' : undefined}
            onClick={onPick}
          >
            {e.text}
          </a>
        </li>
      ))}
    </ol>
  )
}

/**
 * 长投资文档的轻量「本页目录」：折叠在正文开头，章节不足 min 节时不出现。
 * 只在 root 内容变化（watch）时读取一次标题，展开后才跟踪当前段；不浮动、不吸顶，
 * 所以不会和页签、InvestmentOutline 或书阅读器的目录叠在一起——这些页面不要挂它。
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

  useEffect(() => {
    const el = root.current
    setEntries(el ? collectHeadings(el, prefix) : [])
  }, [root, watch, prefix])

  if (!enoughSections(entries, min)) return null
  return (
    <details className="invest-toc" open={open} onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{label}<span>{entries.filter(e => e.level === 2).length || entries.length} 节</span></summary>
      <nav aria-label={label}>
        {open && <TocList entries={entries} onPick={() => setOpen(false)} />}
      </nav>
    </details>
  )
}
