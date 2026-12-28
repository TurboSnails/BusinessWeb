import { useState } from 'react'
import { X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { Dialog } from '../../components/ui/Dialog'
import SmartLink from '../../components/SmartLink'
import { findSearchablePage } from '../../data/siteMap'
import { readRecent } from '../recent-pages/store'
import { currentPagePath } from '../recent-pages/useTrackRecent'
import { pinLabel, removePin, togglePin, usePins } from './store'
import './pins.css'

/** 手机底部「常用」：收藏的页面、最近看过的页面，和「把这一页放进来」 */
export default function PinsSheet({ onClose }: { onClose: () => void }): JSX.Element {
  const { pathname, search } = useLocation()
  const here = currentPagePath(pathname, search)
  const pins = usePins()
  const [recent] = useState(() => readRecent().filter(p => p !== here).map(findSearchablePage).filter(p => p !== null))
  const rest = recent.filter(r => !pins.some(p => p.path === r.path))
  const canAdd = here !== '/' && !pins.some(p => p.path === here)
  return (
    <Dialog open onClose={onClose} title="常用" className="pins-sheet">
      <button type="button" className="pins-sheet__close" aria-label="关闭" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      {canAdd && <button type="button" className="pins-sheet__add" onClick={() => togglePin({ path: here, label: pinLabel(here, document.title) })}>把这一页放进来</button>}
      {pins.length > 0
        ? <ul className="pins-list">{pins.map(p => (
            <li key={p.path}>
              <SmartLink to={p.path} onClick={onClose} aria-current={p.path === here ? 'page' : undefined}>{p.label}</SmartLink>
              <button type="button" aria-label={`拿掉${p.label}`} onClick={() => removePin(p.path)}><X size={16} aria-hidden="true" /></button>
            </li>
          ))}</ul>
        : <p className="pins-sheet__empty">还没有放东西。打开常看的页面，点一下星标，下次从这里直接进。</p>}
      {rest.length > 0 && <>
        <h3>最近看过</h3>
        <ul className="pins-list">{rest.map(p => <li key={p.path}><SmartLink to={p.path} onClick={onClose}>{p.label}</SmartLink></li>)}</ul>
      </>}
    </Dialog>
  )
}
