import React, { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** Keep the fallback next to its example, even in a long list of commands. */
export default function CopyExample({ text, label, action = '复制示例' }: {
  text: string; label?: string; action?: string
}): JSX.Element {
  const [result, setResult] = useState<'copied' | 'manual' | null>(null)
  useEffect(() => {
    if (result !== 'copied') return
    const timeout = setTimeout(() => setResult(null), 2200)
    return () => clearTimeout(timeout)
  }, [result])

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      setResult('manual')
    }
  }

  return (
    <>
      <button type="button" className="catalog-action catalog-copy" aria-label={label ?? action} onClick={() => void copy()}>
        {result === 'copied' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        <span aria-live="polite">{result === 'copied' ? '已复制' : action}</span>
      </button>
      {result === 'manual' && <div className="catalog-manual" role="alert">
        自动复制不可用，请手动复制。
        <textarea aria-label={`手动${action}`} readOnly value={text} onFocus={e => e.currentTarget.select()} />
      </div>}
    </>
  )
}
