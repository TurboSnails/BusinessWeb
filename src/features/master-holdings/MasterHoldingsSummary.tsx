import React from 'react'
import { Link } from 'react-router-dom'
import { freshnessOf } from './freshness'
import { useMasterHoldings } from './load'
import MasterAllocation, { useSectorIndex } from './MasterAllocation'
import { MasterHeader, todayLocal } from './MasterCards'
import MasterHero from './MasterHero'
import type { MasterEntry } from './types'
import '../../styles/master-holdings.css'

function Allocation({ master, checkedAt }: { master: MasterEntry; checkedAt: string }): JSX.Element {
  const sectors = useSectorIndex()
  const freshness = freshnessOf(master, checkedAt, todayLocal())
  return (
    <section className={`mm-detail__section mh-summary${freshness.level === 'stale' ? ' mh-detail--stale' : ''}`} aria-labelledby="mh-summary-title">
      <h2 id="mh-summary-title">持仓与仓位分布</h2>
      <p className="mm-detail__intro">{master.filer} 申报的 13F 季度快照：持仓只代表报告期末那一天，之后可能已经买卖；只含美股多头与上市期权。不是当前仓位，不构成买卖建议。</p>
      <MasterHero master={master} sectors={sectors} compact />
      <MasterHeader master={master} freshness={freshness} />
      <p className="mh-links">
        <Link to={`/invest/macro-masters?view=holdings&master=${master.slug}`}>在大师持仓页打开，并与其他大师对比</Link>
      </p>
      <MasterAllocation master={master} sectors={sectors} />
    </section>
  )
}

/** 大师详情页「持仓与仓位分布」：与大师持仓页的单人视图共用同一组件；已去世的写一句原因 */
export default function MasterHoldingsSummary({ slug }: { slug: string }): JSX.Element | null {
  const holdings = useMasterHoldings()
  if (holdings.state !== 'ok') return null
  const { data } = holdings
  const deceased = data.deceased.find(d => d.slug === slug)
  if (deceased) {
    return (
      <section className="mm-detail__section mh-summary" aria-labelledby="mh-summary-title">
        <h2 id="mh-summary-title">持仓与仓位分布</h2>
        <p className="mh-deceased">{deceased.name}{deceased.reason}，所以大师持仓页里没有这一位。</p>
      </section>
    )
  }
  const master = data.masters.find(m => m.slug === slug)
  return master ? <Allocation master={master} checkedAt={data.checkedAt} /> : null
}
