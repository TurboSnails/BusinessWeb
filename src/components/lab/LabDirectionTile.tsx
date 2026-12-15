import React from 'react'
import { Link } from 'react-router-dom'
import type { LabDirection } from '../../data/aiLab'

function starsLabel(fit: number): string {
  return '★'.repeat(fit) + '☆'.repeat(5 - fit)
}

/**
 * LabDirectionTile -- 山水册页版方向卡片（`ss-card ss-dir`）。
 *
 * 进行中的方向加 `ss-dir--on` 和 `ss-status--on`。
 */
export default function LabDirectionTile({ direction: d }: { direction: LabDirection }): JSX.Element {
  const isOn = d.status === '进行中'
  return (
    <li>
      <Link to={`/ai/${d.slug}`} className={`ss-card ss-dir${isOn ? ' ss-dir--on' : ''}`}>
        <h3>{d.title}</h3>
        <p>{d.reason}</p>
        <span className="ss-dir__meta">
          <span className={`ss-status${isOn ? ' ss-status--on' : ''}`}>{d.status}</span>
          <span className="ss-dir__stars" role="img" aria-label={`匹配度 ${d.fit}/5`}>{starsLabel(d.fit)}</span>
          {d.hoursPerWeek !== undefined && <span className="ss-dir__time">每周 {d.hoursPerWeek}h</span>}
        </span>
      </Link>
    </li>
  )
}
