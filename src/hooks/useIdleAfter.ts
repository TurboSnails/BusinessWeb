import { useEffect, useState } from 'react'

/** Let React paint the first readings before starting the next group of requests. */
export function useIdleAfter(ready: boolean): boolean {
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!ready || started) return
    const start = () => setStarted(true)
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(start, { timeout: 600 })
      return () => window.cancelIdleCallback(id)
    }
    const id = window.setTimeout(start, 32)
    return () => window.clearTimeout(id)
  }, [ready, started])
  return ready && started
}
