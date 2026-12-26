import { useEffect, useState } from 'react'

/** 跨过收盘或数据更新时间时，正在看的页面也要重新判断。 */
export function useMinuteClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const update = () => setNow(new Date())
    const timer = window.setTimeout(update, 60_000 - (Date.now() % 60_000))
    window.addEventListener('focus', update)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', update)
    }
  }, [now])
  return now
}
