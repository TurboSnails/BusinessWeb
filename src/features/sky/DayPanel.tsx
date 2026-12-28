import { useState } from 'react'
import { X } from 'lucide-react'
import { Dialog } from '../../components/ui/Dialog'
import { DayTrack } from './DayTrack'
import { phaseAt, type SkyMode } from './sky'
import { setSkyMode, useSky } from './useSky'
import './dayPanel.css'

const MODES: Array<{ id: SkyMode; label: string; note: string }> = [
  { id: 'auto', label: '跟着时间', note: '早上变亮，晚上 7 点以后变暗。' },
  { id: 'day', label: '一直白天', note: '固定用浅色。' },
  { id: 'night', label: '一直夜里', note: '固定用深色，晚上看不刺眼。' },
]

export default function DayPanel({ onClose }: { onClose: () => void }): JSX.Element {
  const sky = useSky()
  const [minute, setMinute] = useState<number | null>(null)
  return (
    <Dialog open onClose={onClose} title="今天" className="day-panel">
      <button type="button" className="day-panel__close" aria-label="关闭" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      <div className="day-panel__sky sky-block" data-sky={minute === null ? sky.phase : phaseAt(Math.floor(minute / 60))}>
        <DayTrack onPreview={setMinute} />
      </div>
      <fieldset className="day-panel__modes">
        <legend>页面明暗</legend>
        <div>
          {MODES.map(m => (
            <button key={m.id} type="button" aria-pressed={sky.mode === m.id}
              onClick={e => setSkyMode(m.id, { x: e.clientX || innerWidth / 2, y: e.clientY || 0 })}>{m.label}</button>
          ))}
        </div>
        <p>{MODES.find(m => m.id === sky.mode)?.note}</p>
      </fieldset>
    </Dialog>
  )
}
