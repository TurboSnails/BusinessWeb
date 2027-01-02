import React, { lazy, Suspense, useId, useMemo, useState } from 'react'
import { isWide } from '../../hooks/useWide'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChartNoAxesCombined, ChevronDown } from 'lucide-react'
import ErrorBoundary from '../../components/ErrorBoundary'
import { dailyTierChanges, tierLabel, toDailyPoints } from '../macro-posture/composite/timeline/dailyMath'
import type { DailyFile } from '../macro-posture/composite/types'
import type { PostureSnapshot, useDeskPosture } from './posture'
import '../../styles/mp-timeline.css'
import './macroPostureCard.css'

const TimelineView = lazy(()=>import('../macro-posture/composite/timeline/TimelineView'))

function DailyChart({file}: {file: DailyFile}) {
  const changes = useMemo(()=>dailyTierChanges(file),[file])
  const points = useMemo(()=>toDailyPoints(file.rows),[file])
  return <>
    <TimelineView mode="day" defaultPreset="全部" points={points} changes={changes}/>
    <details className="idk-timeline-notes">
      <summary>数据来源与定档说明</summary>
      <p>价格线为标普 500 每日收盘，对数坐标。衰退阴影仅供事后对照。三角标记按相邻交易日的档位变化绘制，换档原因最多保留最近 200 条。</p>
      <ul>{file.disclosures.map(text=><li key={text}>{text}</li>)}</ul>
    </details>
  </>
}

type Props = { live: ReturnType<typeof useDeskPosture>; issue: string | null } | { saved: PostureSnapshot }

export function MacroPostureCard(props: Props) {
  const id = useId()
  const [open,setOpen] = useState(isWide)
  const live = 'live' in props ? props.live : null
  const issue = 'live' in props ? props.issue : null
  const summary = 'saved' in props ? props.saved : props.live.data?.summary
  const file = live?.data?.file
  const previous = summary?.lastOfficial
  return <section className="idk-posture" aria-label="美国宏观攻守">
    <div className="idk-posture-head">
      <div className="idk-posture-name">
        <Link to="/invest/macro-posture?market=us"><ChartNoAxesCombined size={17} aria-hidden="true"/>宏观攻守<ArrowUpRight size={15} aria-hidden="true"/></Link>
        <small>美国 · 标普 500 日线{!live && ' · 复盘存档'}</small>
      </div>
      {summary ? <>
        {issue ? <p role="status">暂停档位建议。{issue}。</p> : <>
          <div className="idk-posture-pair">
            <div><small>最终档位</small><strong data-tier={summary.final}>{tierLabel(summary.final)}</strong></div>
            <div><small>周期档位</small><strong data-tier={summary.regime}>{tierLabel(summary.regime)}</strong></div>
          </div>
          <div className="idk-posture-date">
            <div><time>{summary.date}</time> · {summary.official ? '月末正式定档' : '月中预估，月底可能变'}
              {summary.stale && ' · 待更新'}{summary.partial && ' · 部分数据缺失'}</div>
            {!summary.official && <small>最近月末正式档　{previous ? previous.date+' · '+tierLabel(previous.final) : '暂无记录'}</small>}
          </div>
        </>}
        {file && <button type="button" aria-controls={id} aria-expanded={open} onClick={()=>setOpen(!open)}
          className="idk-posture-toggle" aria-label={(open?'收起':'展开')+'宏观攻守时间线'}>
          {open?'收起':'展开'}{issue ? '历史' : ''}时间线<ChevronDown size={16} aria-hidden="true"/>
        </button>}
      </> : <div role="status">{live?.data===null ? <>日线暂不可用，无法核对档位。 <button className="idk-posture-retry" onClick={live.retry}>重试宏观攻守</button></> : '正在读取每日档位…'}</div>}
    </div>
    {file && <div id={id} hidden={!open} className="idk-posture-chart">
      {open && <ErrorBoundary><Suspense fallback={<p role="status">正在打开时间线…</p>}><DailyChart file={file}/></Suspense></ErrorBoundary>}
    </div>}
  </section>
}
