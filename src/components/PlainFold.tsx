import React, { useEffect, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import '../styles/plain-fold.css'

/** 打开某一块（页内导航、证据跳转用）；不是折叠块就什么也不做 */
export function openFold(id: string): void {
  const details = document.getElementById(id)?.querySelector<HTMLDetailsElement>(':scope > details.pf-fold')
  if (details) details.open = true
}

/** 把包着某个元素的折叠块全部打开，跳过去之前用 */
export function openAround(el: Element | null | undefined): void {
  for (let p = el?.closest('details'); p; p = p.parentElement?.closest('details')) p.open = true
}

function hashTarget(): HTMLElement | null {
  const raw = window.location.hash.slice(1)
  if (!raw) return null
  try { return document.getElementById(decodeURIComponent(raw)) } catch { return null }
}

/**
 * 收起来的一块：标题下面先用一句大白话说结果，点开才看数字。
 * 网址的 #锚点 指到这一块（或块里的任何东西）时自动打开。
 */
export default function PlainFold({ id, title, plain, className, defaultOpen = false, children }: {
  id: string
  title: string
  plain: string
  className?: string
  defaultOpen?: boolean
  children: React.ReactNode
}): JSX.Element {
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const sync = (): void => {
      const target = hashTarget()
      if (target && ref.current?.contains(target)) openFold(id)
    }
    sync()
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [id])
  return (
    <section ref={ref} id={id} className={`pf-wrap ${className ?? ''}`.trim()} aria-labelledby={`${id}-title`}>
      <details className="pf-fold" open={defaultOpen} data-outline-open="">
        <summary className="summary-plain pf-summary">
          <h2 id={`${id}-title`}>{title}</h2>
          <span className="pf-plain">{plain}</span>
          <ChevronDown className="pf-icon" size={18} strokeWidth={2} aria-hidden="true" />
        </summary>
        <div className="pf-body">{children}</div>
      </details>
    </section>
  )
}
