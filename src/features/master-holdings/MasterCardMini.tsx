import React from 'react'
import { Link } from 'react-router-dom'
import { ACTION_GLYPH, ACTION_NAME, actionKind } from './actions'
import { fmtUsd, fmtWeight } from './format'
import type { MasterFreshness } from './freshness'
import { headline, quarterCounts } from './narrative'
import { masterProfile } from './profiles'
import type { HoldingRow, MasterEntry } from './types'

const GROUP_LABEL: Record<MasterEntry['group'], string> = { value: '价值组', macro: '宏观组' }

type Segment = { key: string; code: string; weight: number; kind: string; title: string }

/** 迷你仓位条的分段：前 5 大按股票占比，剩余合成「其他」 */
export function miniSegments(master: MasterEntry): Segment[] {
  const stocks = master.holdings.filter(r => r.shares > 0).sort((a, b) => b.value - a.value)
  const total = stocks.reduce((s, r) => s + r.value, 0)
  if (total <= 0) return []
  const seg = (row: HoldingRow): Segment => {
    const kind = actionKind(row)
    return { key: row.key, code: row.ticker ?? row.issuer, weight: row.value / total, kind, title: ACTION_NAME[kind] }
  }
  const head = stocks.slice(0, 5).map(seg)
  const rest = stocks.slice(5)
  if (rest.length) {
    const weight = rest.reduce((s, r) => s + r.value, 0) / total
    head.push({ key: '__rest', code: `其他 ${rest.length} 家`, weight, kind: 'rest', title: '其余合并' })
  }
  return head
}

/** 前 5 大分段横条：SVG 属性定宽（不用内联样式），颜色与仓位地图同一套动作配色 */
function MiniBar({ segments }: { segments: Segment[] }): JSX.Element {
  let x = 0
  return (
    <svg className="mh-mini__bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
      {segments.map(s => {
        const w = s.weight * 100
        const rect = <rect key={s.key} className={`mh-mini__seg mh-act--${s.kind}`} x={x} y={0} width={Math.max(0, w)} height={8} />
        x += w
        return rect
      })}
    </svg>
  )
}

/** 总览页的一张大师卡：整卡是一个链接，进入这位的独立视图 */
export default function MasterCardMini({ master, freshness, href, notes, warnings }: {
  master: MasterEntry
  freshness: MasterFreshness
  href: string
  notes: string[]
  warnings: string[]
}): JSX.Element {
  const profile = masterProfile(master.slug, master.name)
  const stocks = master.holdings.filter(r => r.shares > 0)
  const stockTotal = stocks.reduce((s, r) => s + r.value, 0)
  const segments = miniSegments(master)
  const top5 = segments.filter(s => s.kind !== 'rest').reduce((s, x) => s + x.weight, 0)
  const line = headline(master)
  const counts = quarterCounts(master)
  const fresh = { latest: '最新', awaiting: '等待新一期', stale: '已过期' }[freshness.level]

  return (
    <Link
      to={href}
      className={`mh-mini mh-mini--${master.group}`}
      aria-label={`${master.name}（${GROUP_LABEL[master.group]}，${fresh}）${line ? `：${line}` : ''}。${warnings.map(w => `${w}。`).join('')}打开这位的仓位分布`}
    >
      <span className="mh-mini__top">
        <span className={`mh-avatar mh-avatar--${master.group}`} aria-hidden="true">{profile.initial}</span>
        <span className="mh-mini__who">
          <strong className="mh-mini__name">{master.name}</strong>
          <span className="mh-mini__filer">{master.filer}</span>
          <span className={`mh-group-chip mh-group-chip--${master.group}`}>{GROUP_LABEL[master.group]}</span>
        </span>
        <span className="mh-mini__go" aria-hidden="true">›</span>
      </span>
      {profile.oneLiner && <span className="mh-mini__style" title={profile.oneLiner}>{profile.oneLiner}</span>}

      {line && <span className="mh-mini__headline">{line}</span>}

      {segments.length > 0
        ? (
          <span className="mh-mini__map">
            <MiniBar segments={segments} />
            <span className="mh-mini__codes">
              {segments.map(s => (
                <span key={s.key} className="mh-mini__code">
                  <span className={`mh-mini__dot mh-act--${s.kind}`} aria-hidden="true">{s.kind === 'rest' ? '' : ACTION_GLYPH[s.kind as keyof typeof ACTION_GLYPH]}</span>
                  {s.code} <small>{fmtWeight(s.weight)}</small>
                </span>
              ))}
            </span>
          </span>
        )
        : <span className="mh-mini__empty">暂无股票持仓</span>}

      <span className="mh-mini__stats">
        <span><small>本季股票市值</small><strong>{stocks.length ? fmtUsd(stockTotal) : '—'}</strong></span>
        <span><small>持仓只数</small><strong>{stocks.length}</strong></span>
        <span><small>前 5 大</small><strong>{stocks.length ? fmtWeight(top5) : '—'}</strong></span>
      </span>

      {counts.compared > 0
        ? (
          <span className="mh-mini__moves">
            <span className="mh-tag mh-act--new"><span aria-hidden="true" className="mh-tag__glyph">★</span>新进 {counts.added}</span>
            <span className="mh-tag mh-act--add"><span aria-hidden="true" className="mh-tag__glyph">▲</span>加仓 {counts.adds}</span>
            <span className="mh-tag mh-act--trim"><span aria-hidden="true" className="mh-tag__glyph">▼</span>减仓 {counts.trims}</span>
            {!master.confidentialOmitted && counts.exits > 0 && (
              <span className="mh-tag mh-act--exit"><span aria-hidden="true" className="mh-tag__glyph">✕</span>清仓 {counts.exits}</span>
            )}
            {!master.confidentialOmitted && counts.sideLeft > 0 && (
              <span className="mh-tag mh-act--side" title="股票已清，本季表里仍有期权或可转债">
                <span aria-hidden="true" className="mh-tag__glyph">◇</span>股票已清，仍有期权等 {counts.sideLeft}
              </span>
            )}
          </span>
        )
        : stocks.length > 0 && <span className="mh-mini__moves"><span className="mh-tag mh-act--none">无上季对比</span></span>}

      {(warnings.length > 0 || notes.length > 0) && (
        <span className="mh-mini__notes">
          {warnings.map(text => <small key={text} className="mh-mini__warn">{text}</small>)}
          {notes.map(text => <small key={text} className="mh-mini__note">{text}</small>)}
        </span>
      )}

      <span className="mh-mini__foot">
        <span className={`mh-badge mh-badge--${freshness.level}`}>{fresh}</span>
        <span>持仓真实日 {master.period ?? '—'}{freshness.daysSincePeriod != null ? ` · 距今 ${freshness.daysSincePeriod} 天` : ''}</span>
      </span>
    </Link>
  )
}
