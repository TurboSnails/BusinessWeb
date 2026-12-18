import { useEffect, useState } from 'react'

// 长期开着仪表盘时定期确认部署版本。后台标签页暂停，重新可见时补一次。
const interval = 30 * 60_000
export function useHealthRefresh() {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let last = Date.now()
    const check = () => {
      if (document.hidden || Date.now()-last < interval) return
      last = Date.now()
      setTick(n => n+1)
    }
    const timer = window.setInterval(check, interval)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  return tick
}
