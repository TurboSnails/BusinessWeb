import { useEffect, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { currentPagePath } from '../recent-pages/useTrackRecent'
import { PIN_LIMIT, pinLabel, togglePin, usePins } from './store'

const SAY = { added: '放进常用了', removed: '从常用里拿掉了', full: `常用最多放 ${PIN_LIMIT} 个，先拿掉一个`, failed: '这台设备存不了，没收成' }

/** 把当前页放进「常用」。首页不收 */
export default function PinButton(): JSX.Element | null {
  const { pathname, search } = useLocation()
  const path = currentPagePath(pathname, search)
  const pinned = usePins().some(p => p.path === path)
  const [say, setSay] = useState('')
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => setSay(''), [path])
  if (path === '/') return null
  return (
    <span className="pin-btn">
      <button type="button" aria-pressed={pinned} aria-label={pinned ? '从常用里拿掉这一页' : '把这一页放进常用'} title={pinned ? '已在常用里' : '放进常用'}
        onClick={() => {
          setSay(SAY[togglePin({ path, label: pinLabel(path, document.title) })])
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => setSay(''), 2400)
        }}>
        <Star size={20} aria-hidden="true" />
      </button>
      <span className="pin-btn__say" aria-live="polite">{say}</span>
    </span>
  )
}
