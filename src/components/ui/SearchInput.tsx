import { forwardRef, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'defaultValue'> & {
  value: string
  onQuery: (value: string) => void
}

/** 输入立即回显。拼音组合只在框内更新，选词后才改路由、查索引和刷新列表。 */
export const SearchInput = forwardRef<HTMLInputElement, Props>(function SearchInput(
  { value, onQuery, onKeyDown, ...props }, ref,
) {
  const [draft, setDraft] = useState(value)
  const composing = useRef(false)
  const committed = useRef(value)
  useLayoutEffect(() => {
    committed.current = value
    if (!composing.current) setDraft(value)
  }, [value])

  function edit(next: string) {
    setDraft(next)
    // 部分输入法在 compositionend 后还会补发相同的 input。
    if (composing.current || committed.current === next) return
    committed.current = next
    onQuery(next)
  }

  return <input {...props} ref={ref} value={draft}
    onCompositionStart={() => { composing.current = true }}
    onCompositionEnd={e => { composing.current = false; edit(e.currentTarget.value) }}
    onChange={e => edit(e.currentTarget.value)}
    onKeyDown={e => {
      if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) {
        e.stopPropagation()
        return
      }
      onKeyDown?.(e)
    }}
  />
})
