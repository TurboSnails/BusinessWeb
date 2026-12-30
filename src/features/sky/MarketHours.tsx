import { ChevronDown, Clock3 } from 'lucide-react'
import { useMinuteClock } from '../../utils/useMinuteClock'
import { allMarkets } from './markets'
import { DayTrack } from './DayTrack'
import type { SkyPhase } from './sky'

export function MarketHours({ phase, onPreview }: { phase: SkyPhase; onPreview: (minute: number | null) => void }) {
  const now = useMinuteClock()
  return (
    <details className="market-hours" onToggle={e => { if (!e.currentTarget.open) onPreview(null) }}>
      <summary>
        <time><Clock3 size={16} aria-hidden="true" />{now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}</time>
        {allMarkets(now).map(m => (
          <span key={m.market} data-open={m.state === 'open' || undefined}>
            <b>{m.name}</b>{m.state === 'closed' && m.label === '没开盘' ? '未开盘' : m.label}<small>{m.next}</small>
          </span>
        ))}
        <span className="market-hours__more"><span>交易时段</span><ChevronDown size={16} aria-hidden="true" /></span>
      </summary>
      <div className="sky-block" data-sky={phase}><DayTrack onPreview={onPreview} /></div>
    </details>
  )
}
