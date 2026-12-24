import { useEffect, useState } from 'react'
import { localDay } from '../../utils/date'

/** 本机日期；跨过零点或切回页面时更新 */
export function useLocalDay(): string {
  const [day, setDay] = useState(localDay)
  useEffect(() => {
    const update = () => setDay(localDay())
    const timer = window.setInterval(update, 60000)
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [])
  return day
}
