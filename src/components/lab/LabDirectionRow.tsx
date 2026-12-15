import React from 'react'
import { Link } from 'react-router-dom'
import type { LabDirection } from '../../data/aiLab'

function starsLabel(fit: number): string {
  return '★'.repeat(fit) + '☆'.repeat(5 - fit)
}

export default function LabDirectionRow({ direction: d }: { direction: LabDirection }): JSX.Element {
  const meta: string[] = []
  if (d.hoursPerWeek !== undefined) meta.push(`每周 ${d.hoursPerWeek}h`)
  return (
    <li>
      <Link to={`/ai/${d.slug}`} className="ai-dir-row">
        <span className="ai-dir-row__name">{d.title}</span>
        <span className="ai-dir-row__desc">{d.reason}</span>
        <span className="ai-dir-row__info">
          {d.status === '进行中'
            ? <span className="ai-dir-row__status-stamp">{d.status}</span>
            : <span className="ai-dir-row__status">{d.status}</span>}
          <span className="ai-dir-row__stars" role="img" aria-label={`匹配度 ${d.fit}/5`}>{starsLabel(d.fit)}</span>
          {meta.length > 0 && <span className="ai-dir-row__time">{meta.join(' · ')}</span>}
          <span className="wen-toc__arrow" aria-hidden="true">→</span>
        </span>
      </Link>
    </li>
  )
}
