import React from 'react'
import { Link } from 'react-router-dom'
import {
  CANNOT_DO,
  MAP_AS_OF,
  MAP_STATUS_LABEL,
  RESEARCH_GAPS,
  RESEARCH_MAP,
  RESEARCH_QUEUE,
  type MapCell,
  type MapStatus,
} from './data/research-map'
import ResearchPriorities from './ResearchPriorities'
import PortfolioDiagnosis from './PortfolioDiagnosis'
import '../../styles/research-map.css'

const MARKETS: Array<{ key: 'us' | 'cn' | 'hk'; label: string }> = [
  { key: 'us', label: '美股' },
  { key: 'cn', label: 'A 股' },
  { key: 'hk', label: '港股' },
]
const LEGEND = Object.keys(MAP_STATUS_LABEL) as MapStatus[]

/** 同一方向的不同策略、数据能力与研究结果可以并存，不让其中一项代表整格。 */
export function cellStatus(cells: MapCell[]): MapStatus | 'mixed' | null {
  if (!cells.length) return null
  return cells.every(c => c.s === cells[0].s) ? cells[0].s : 'mixed'
}

export function mapTally(): Record<MapStatus | 'mixed', number> {
  const tally = Object.fromEntries([...LEGEND, 'mixed'].map(s => [s, 0])) as Record<MapStatus | 'mixed', number>
  for (const row of RESEARCH_MAP) {
    for (const m of MARKETS) {
      const s = cellStatus(row[m.key])
      if (s) tally[s] += 1
    }
  }
  return tally
}

function Pill({ s }: { s: MapStatus }): JSX.Element {
  return <span className="rm-pill" data-s={s}>{MAP_STATUS_LABEL[s]}</span>
}

export default function ResearchMap(): JSX.Element {
  const tally = mapTally()
  const cells = RESEARCH_MAP.length * MARKETS.length
  return (
    <div className="rm" data-testid="research-map">
      <ResearchPriorities />
      <section className="lab-overview" aria-labelledby="rm-title">
        <h2 id="rm-title" className="lab-overview__title">研究地图：14 个方向 × 3 个市场</h2>
        <p className="lab-overview__hint">
          截至 {MAP_AS_OF}，{cells} 个方向与市场组合中，{tally.mixed} 格有多种状态，{cells - tally.mixed} 格状态一致。
          各项单列，避免用表现最好的一项代表整个方向。
        </p>
        <p className="rm-note">
          “历史过线”仅指某次检验。“已具备”指工具或数据条件。后续重测有变化时，保留原判并列出复核意见。
          <Link to="/invest/strategy-lab?tab=search&q=%3DL-157">查看 L-157 重测</Link>
        </p>
        <div className="rm-legend" aria-label="状态图例">{LEGEND.map(s => <Pill key={s} s={s} />)}</div>
        <div className="rm-colhead" aria-hidden="true"><span>方向</span>{MARKETS.map(m => <span key={m.key}>{m.label}</span>)}</div>
        <ol className="rm-rows" data-testid="rm-rows">
          {RESEARCH_MAP.map(row => (
            <li key={row.no} className="rm-row">
              <div className="rm-row__head">
                <span className="rm-row__no">{row.no}</span>
                <span className="rm-row__name">{row.name}</span>
                <span className="rm-row__hint">{row.hint}</span>
              </div>
              {MARKETS.map(m => (
                <div key={m.key} className="rm-cell">
                  <span className="rm-cell__market">{m.label}</span>
                  <ul className="rm-cell__list">
                    {row[m.key].map(c => (
                      <li key={c.text}><Pill s={c.s} /><span>{c.text}</span></li>
                    ))}
                  </ul>
                </div>
              ))}
            </li>
          ))}
        </ol>
      </section>

      <section className="lab-overview" aria-labelledby="rm-queue-title">
        <h2 id="rm-queue-title" className="lab-overview__title">研究档案与暂停原因</h2>
        <p className="lab-overview__hint">
          核对暂停、撤回与未通过的原因。已在跟踪的研究见<Link to="/invest/strategy-lab?tab=forward">哪天出结果</Link>，因子检验见<Link to="/invest/factor-lab">因子实验室</Link>。
        </p>
        <ul className="lab-rcards" data-testid="rm-queue">
          {RESEARCH_QUEUE.map(q => (
            <li key={q.id} className="rm-qcard">
              <div className="lab-rcard__meta">
                <Pill s={q.stateKind} />
                <span>{q.id}</span>
                <span>{q.state}</span>
              </div>
              <h3 className="rm-qcard__title">{q.title}</h3>
              <p className="rm-qcard__text">{q.detail}</p>
              <p className="rm-qcard__next">下一步：{q.next}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="lab-overview" aria-labelledby="rm-gaps-title">
        <h2 id="rm-gaps-title" className="lab-overview__title">数据缺口与准备工作</h2>
        <p className="lab-overview__hint">补齐数据后仍要查重和预注册。每份预注册最多 2 个确认候选。</p>
        <ol className="rm-gaps" data-testid="rm-gaps">
          {RESEARCH_GAPS.map(g => (
            <li key={g.title}>
              <strong>{g.title}</strong>：{g.why}
              {g.blocker ? <span className="rm-gaps__blocker">卡在：{g.blocker}</span> : null}
            </li>
          ))}
        </ol>
        <p className="rm-note">尚缺长期可核对的数据，包括{CANNOT_DO.join('；')}。</p>
      </section>

      <PortfolioDiagnosis />
    </div>
  )
}
