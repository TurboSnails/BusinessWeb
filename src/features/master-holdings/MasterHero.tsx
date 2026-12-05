import React, { useMemo } from 'react'
import { fmtUsd } from './format'
import { buildNarrative } from './narrative'
import { masterProfile } from './profiles'
import type { MasterEntry } from './types'
import { narrativeGroupOf, type SectorIndex } from './MasterAllocation'

export const GROUP_LABEL: Record<MasterEntry['group'], string> = { value: '价值组', macro: '宏观组' }
const GROUP_NOTE: Record<MasterEntry['group'], string> = { value: '进入选股排序', macro: '只看风向，不进选股排序' }

export function Avatar({ slug, name, group, size = 'md' }: { slug: string; name: string; group: MasterEntry['group']; size?: 'sm' | 'md' }): JSX.Element {
  return <span className={`mh-avatar mh-avatar--${group} mh-avatar--${size}`} aria-hidden="true">{masterProfile(slug, name).initial}</span>
}

function Story({ master, sectors, headingLevel }: { master: MasterEntry; sectors: SectorIndex | null | undefined; headingLevel: 2 | 3 }): JSX.Element | null {
  const sentences = useMemo(() => buildNarrative(master, narrativeGroupOf(sectors)), [master, sectors])
  if (!sentences.length) return null
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  return (
    <div className="mh-hero__story">
      <Heading className="mh-hero__story-title">这一季他在做什么</Heading>
      <p className="mh-hero__story-text">
        {sentences.map(s => <span key={s}>{s}</span>)}
      </p>
      <p className="mh-hero__fine">按本季 13F 数据用固定规则自动写成，只描述仓位变化，不代表本人观点。</p>
    </div>
  )
}

/**
 * 人物卡：头像、姓名、机构、组别、一句话风格、本季股票市值，下面是自动生成的「这一季他在做什么」。
 * compact 用在大师详情页（页首已有姓名与风格），只留市值与这一季的描述。
 */
export default function MasterHero({ master, sectors, titleId, compact = false }: {
  master: MasterEntry
  sectors: SectorIndex | null | undefined
  titleId?: string
  compact?: boolean
}): JSX.Element {
  const profile = masterProfile(master.slug, master.name)
  const stocks = master.holdings.filter(r => r.shares > 0)
  const stockTotal = stocks.reduce((s, r) => s + r.value, 0)
  const value = (
    <div className="mh-hero__value">
      <span>本季股票市值</span>
      <strong>{stocks.length ? fmtUsd(stockTotal) : '—'}</strong>
      <small>{stocks.length} 只股票{master.period ? ` · ${master.period}` : ''}</small>
    </div>
  )
  if (compact) {
    return (
      <section className="mh-hero mh-hero--compact" aria-label={`${master.name}这一季`}>
        <div className="mh-hero__row">
          <Story master={master} sectors={sectors} headingLevel={3} />
          {value}
        </div>
      </section>
    )
  }
  return (
    <section className={`mh-hero mh-hero--${master.group}`} aria-label={`${master.name}人物卡`}>
      <div className="mh-hero__row">
        <div className="mh-hero__id">
          <Avatar slug={master.slug} name={master.name} group={master.group} />
          <div className="mh-hero__who">
            <h1 id={titleId} className="mh-hero__name">
              {master.name}{' '}<span className="mh-hero__suffix">· 13F 持仓与仓位分布</span>
            </h1>
            <p className="mh-hero__meta">
              <span>{master.filer}</span>
              <span className={`mh-group-chip mh-group-chip--${master.group}`}>{GROUP_LABEL[master.group]}，{GROUP_NOTE[master.group]}</span>
              {profile.role && <span>{profile.role}</span>}
            </p>
            {profile.oneLiner && (
              <p className="mh-hero__style">
                <span aria-hidden="true" className="mh-hero__quote">“</span>{profile.oneLiner}
                {profile.basis && <small className="mh-hero__basis">依据：{profile.basis}</small>}
              </p>
            )}
          </div>
        </div>
        {value}
      </div>
      <Story master={master} sectors={sectors} headingLevel={2} />
    </section>
  )
}
