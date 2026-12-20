import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import type { LabDirection } from '../../data/aiLab'

function starsLabel(fit: number): string {
  return '★'.repeat(fit) + '☆'.repeat(5 - fit)
}

function statusTone(status: LabDirection['status']): 'on' | 'idle' | 'off' {
  if (status === '进行中') return 'on'
  if (status === '不做' || status === '已停止') return 'off'
  return 'idle'
}

export function LabStatus({ status }: { status: LabDirection['status'] }): JSX.Element {
  return <span className={`alh-status alh-status--${statusTone(status)}`}>{status}</span>
}

export function LabStars({ fit }: { fit: number }): JSX.Element {
  return <span className="alh-stars" role="img" aria-label={`匹配度 ${fit}/5`}>{starsLabel(fit)}</span>
}

/**
 * LabDirectionTile -- AI 实验室首页「候选方向」里的一行：
 * 标题 + 一句理由在左，匹配度、每周时间、状态在右，整行可点进详情页。
 */
export default function LabDirectionTile({ direction: d }: { direction: LabDirection }): JSX.Element {
  return (
    <li>
      <Link to={`/ai/${d.slug}`} className="alh-row">
        <span className="alh-row__main">
          <b>{d.title}</b>
          <small>{d.reason}</small>
        </span>
        <span className="alh-row__meta">
          <LabStars fit={d.fit} />
          {d.hoursPerWeek !== undefined && <span className="alh-row__time">每周 {d.hoursPerWeek} 小时</span>}
          <LabStatus status={d.status} />
        </span>
        <ArrowRight className="alh-row__go" size={16} aria-hidden="true" />
      </Link>
    </li>
  )
}
