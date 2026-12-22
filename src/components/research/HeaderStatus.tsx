// 公司页首屏的两块说明：财报新旧提示，以及「几套估值怎么看」。
import React from 'react'
import { Badge } from '../ui'
import { researchDateText, STALE_LABEL, type LatestReport, type ReportFreshness } from '../../features/signals/reportFreshness'
import { ROLE_LABEL, rolesWhy, type ValuationRole, type ValuationRoleKind } from './valuationRoles'

const reportText = (r: LatestReport | undefined): string => (r ? `最近财报 ${r.date}${r.period ? `（${r.period}）` : ''}` : '最近财报日未知')

export function ReportFreshnessNotice({ freshness: f, status }: { freshness: ReportFreshness; status: 'loading' | 'ready' | 'failed' }): JSX.Element {
  if (status === 'loading') return <p className="cd-meta-line" role="status">正在核对最近财报日…</p>
  const link = <a className="rn-link" href="#cd-earnings-track">查看财报记录</a>
  if (f.kind === 'stale') {
    return (
      <div className="cd-fresh is-stale" role="status" data-freshness="stale">
        <p className="cd-fresh__title"><strong>{STALE_LABEL}</strong></p>
        <p>{reportText(f.report)}，{researchDateText(f.research)}{f.noteDate ? `，专题笔记 ${f.noteDate}` : ''}。</p>
        <p>评级和情景价都没有纳入这份财报，只作参考，不计入信号方向。文中的「最新季」也可能已过时。{link}</p>
      </div>
    )
  }
  if (f.kind === 'note') {
    return (
      <div className="cd-fresh" role="status" data-freshness="note">
        <p>评级已按专题笔记 {f.noteDate} 更新，不早于{reportText(f.report)}。正文仍是旧研究（{researchDateText(f.research)}），文中的「最新季」可能已过时。{link}</p>
      </div>
    )
  }
  if (f.kind === 'current') {
    return <p className="cd-meta-line" role="status" data-freshness="current">{reportText(f.report)}，研究不早于这份财报（{f.research ? researchDateText(f.research) : `专题笔记 ${f.noteDate}`}）。</p>
  }
  return (
    <p className="cd-meta-line" role="status" data-freshness="unknown">
      研究是否已纳入最新财报：未知（{reportText(f.report)}，{researchDateText(f.research)}）。{status === 'failed' ? '财报日期这次没有读全。' : ''}
    </p>
  )
}

const TONE: Record<ValuationRoleKind, 'accent' | 'warm' | 'neutral' | 'muted'> = {
  adopted: 'accent', check: 'warm', pending: 'warm', expired: 'warm', reference: 'neutral', excluded: 'muted', own: 'neutral',
}

export function ValuationRolesPanel({ roles, footer }: { roles: readonly ValuationRole[]; footer?: React.ReactNode }): JSX.Element | null {
  if (!roles.length) return null
  const why = rolesWhy(roles)
  return (
    <section className="cd-roles" aria-label="几套估值怎么看">
      <p className="cd-roles__title">几套估值怎么看</p>
      <ul>
        {roles.map(r => (
          <li key={r.key} data-role={r.role} data-valuation={r.key}>
            <span className="cd-roles__head">
              <Badge tone={TONE[r.role]}>{ROLE_LABEL[r.role]}</Badge>
              <span className="cd-roles__label">{r.label}</span>
            </span>
            <span className="cd-roles__value">{r.base ? <strong className="cd-num">{r.base}</strong> : '未给价'}{r.gap && <small>{r.gap}</small>}</span>
            <span className="cd-roles__note">{r.note}</span>
          </li>
        ))}
      </ul>
      {why && <p className="cd-roles__why">{why}</p>}
      {footer}
    </section>
  )
}
