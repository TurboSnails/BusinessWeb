import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import { Page } from '../components/ui'
import { buildCycleView } from '../features/macro-masters/cycleView'
import { useReadings } from '../features/macro-masters/readings'
import { TOP_MASTERS } from '../features/macro-masters/top'
import {
  ConsensusPanel,
  MasterSection,
  TopFooter,
  TopHeader,
  TopNav,
  sortTopMasters,
} from '../features/macro-masters/top/index'
import { topPlain } from '../features/macro-masters/top/plain'
import { hold } from '../utils/hold'
import '../styles/macro-masters.css'
import '../styles/top-masters.css'

/** 六位精简版：现在是宏观大师页的「六位精简版」页签（/invest/macro-masters?view=top），旧地址 /invest/top-masters 跳转过来 */
export default function TopMasters({ tabs }: { tabs?: React.ReactNode } = {}): JSX.Element {
  const readings = useReadings()
  const masters = useMemo(() => sortTopMasters(TOP_MASTERS), [])
  const view = readings.state === 'ok' ? buildCycleView(readings.readings) : null
  const takes = view
    ? masters.flatMap(m => {
      const take = view.masters.find(item => item.slug === m.slug)
      return take ? [take] : []
    })
    : null

  return (
    <Page className="tm-page">
      {tabs}
      <TopHeader />
      {masters.length > 0 && readings.state === 'loading' && <div className="plain-card hold-height" style={hold(420, 360)}><p className="plain-card__do">正在读大师们看的数据…</p></div>}
      {readings.state === 'ok' && takes && takes.length > 0 && <PlainCard testId="tm-plain" {...topPlain(masters, takes)}
        action={<>不用动。股票放多少，只看<Link to="/invest/my-rules">「我的策略」</Link>。</>}
        note={`数据到 ${readings.asOf}。是本站照他们公开讲过的方法对出来的，不是他们本人现在的看法。`} />}
      {masters.length > 0 && <TopNav masters={masters} />}
      <ConsensusPanel masters={masters} takes={takes} readings={readings} />
      {masters.map(master => (
        <MasterSection
          key={master.slug}
          master={master}
          take={takes?.find(t => t.slug === master.slug)}
          readings={readings}
        />
      ))}
      <TopFooter masters={masters} />
    </Page>
  )
}
