import React from 'react'
import { ChevronDown } from 'lucide-react'
import { useWideOpen } from '../hooks/useWideOpen'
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

/** 「点开看…」「展开看…」只在收着的时候有用，单独包一层，铺开后由样式藏掉 */
export function splitCue(plain: React.ReactNode): React.ReactNode {
  if (typeof plain !== 'string') return plain
  // 只看最后一句：从「点开」「展开」所在的那个分句开始藏
  const body = plain.replace(/。$/, '')
  const start = Math.max(...['。', '！', '？'].map(c => body.lastIndexOf(c))) + 1
  const last = body.slice(start)
  const word = last.search(/点开|展开/)
  if (word < 0) return plain
  const at = start + Math.max(0, last.lastIndexOf('，', word), last.lastIndexOf('；', word))
  const head = plain.slice(0, at)
  return <>{head}{/[^。！？]$/.test(head) && <span className="pf-stop" />}<span className="pf-cue">{plain.slice(at)}</span></>
}

/**
 * 一块内容：标题下面先用一句大白话说结果，再给数字。电脑上直接铺开；手机上收着，点开才看数字。
 * 网址的 #锚点 指到这一块（或块里的任何东西）时，由 ScrollToHash 打开再滚过去。
 */
export default function PlainFold({ id, title, plain, className, defaultOpen = false, note = false, half = false, testId, children }: {
  id: string
  title: React.ReactNode
  plain: React.ReactNode
  className?: string
  defaultOpen?: boolean
  /** 来源、口径、算法这类备查说明：电脑上也收着 */
  note?: boolean
  /** 内容不宽（单张图、几个数）：宽屏上和相邻的半宽块并排 */
  half?: boolean
  testId?: string
  children: React.ReactNode
}): JSX.Element {
  const fold = useWideOpen(id, defaultOpen, note)
  return (
    <section id={id} className={`pf-wrap ${half ? 'pf-half ' : ''}${className ?? ''}`.trim()} aria-labelledby={`${id}-title`} data-testid={testId}>
      <details className="pf-fold" open={fold.open} onClick={fold.onClick} data-outline-open="">
        <summary className="summary-plain pf-summary">
          <h2 id={`${id}-title`}>{title}</h2>
          <span className="pf-plain">{splitCue(plain)}</span>
          <ChevronDown className="pf-icon" size={18} strokeWidth={2} aria-hidden="true" />
        </summary>
        <div className="pf-body">{children}</div>
      </details>
    </section>
  )
}
