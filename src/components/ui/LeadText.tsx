import React, { useCallback, useEffect, useId, useRef, useState } from 'react'

interface LeadTextProps {
  /** 段落原有类名（如 cs-head__lead），样式照旧 */
  className?: string
  children: React.ReactNode
  'data-testid'?: string
}

/**
 * 页头导语：窄屏（≤640px）只显示前 3 行，下方「展开 / 收起」按钮。
 * - 截断只是视觉上的 line-clamp，文字始终在 DOM 与无障碍树里，读屏可读全文。
 * - 只有真的被截断时才出现按钮；宽屏不截断、不出按钮（样式见 ui.css .lead-clamp）。
 */
export default function LeadText({ className, children, 'data-testid': testId }: LeadTextProps): JSX.Element {
  const id = useId()
  const ref = useRef<HTMLParagraphElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)

  const measure = useCallback((): void => {
    const el = ref.current
    if (!el || expanded) return
    setOverflowing(el.scrollHeight > el.clientHeight + 1)
  }, [expanded])

  useEffect(() => {
    measure()
    const el = ref.current
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(measure) : null
    if (el) ro?.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure])

  const classes = ['lead-clamp', className, expanded ? 'is-expanded' : ''].filter(Boolean).join(' ')

  return (
    <>
      <p ref={ref} id={id} className={classes} data-testid={testId}>
        {children}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          className="lead-clamp__toggle"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? '收起' : '展开'}
        </button>
      )}
    </>
  )
}
