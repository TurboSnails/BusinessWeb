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
import PortfolioDiagnosis from './PortfolioDiagnosis'
import '../../styles/research-map.css'

const MARKETS: Array<{ key: 'us' | 'cn' | 'hk'; label: string }> = [
  { key: 'us', label: '美股' },
  { key: 'cn', label: 'A 股' },
  { key: 'hk', label: '港股' },
]
const LEGEND: MapStatus[] = ['pass', 'partial', 'fail', 'doing', 'note', 'todo', 'blocked', 'warn']

/** 每个格子取「最好的」状态计数：通过 > 部分成立 > 进行中 > 不通过 > 还没做 > 缺数据 > 有缺陷 */
const CELL_RANK: MapStatus[] = ['pass', 'partial', 'doing', 'note', 'fail', 'todo', 'blocked', 'warn']
function cellStatus(cells: MapCell[]): MapStatus | null {
  for (const s of CELL_RANK) if (cells.some(c => c.s === s)) return s
  return null
}

export function mapTally(): Record<MapStatus, number> {
  const tally = Object.fromEntries(LEGEND.map(s => [s, 0])) as Record<MapStatus, number>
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
      <section className="lab-overview" aria-labelledby="rm-title">
        <h2 id="rm-title" className="lab-overview__title">研究地图：14 个方向 × 3 个市场</h2>
        <p className="lab-overview__hint">
          把低频量化常见的 14 个研究方向，逐格对照我们做过的检验，知道哪里做过、结论是什么、哪里还空着。每格按做得最好的一项计：
          {cells} 格里，已通过 {tally.pass}、部分成立 {tally.partial}、进行中 {tally.doing}{tally.note ? `、只描述 ${tally.note}` : ''}、不通过 {tally.fail}、还没做 {tally.todo}、缺数据 {tally.blocked}{tally.warn ? `、只有数据缺陷 ${tally.warn}` : ''}。
          更新到 {MAP_AS_OF}。
        </p>
        <p className="rm-note">
          原则：不把所有方向叠成一个大策略再回测（层层加参数几乎必然过拟合），而是每个方向单独检验，只把单独通过的部件放进综合策略。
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
        <h2 id="rm-queue-title" className="lab-overview__title">排队中、暂停与撤回的研究</h2>
        <p className="lab-overview__hint">
          登记了编号但还没出结论的研究，以及刚出结论、暂留在这里备查的（L-054）。锁箱已确认、还在每月记账的候选（L-038、L-043、L-045）在「哪天出结果」页签；因子候选见<Link to="/invest/factor-lab">因子实验室</Link>。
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
        <h2 id="rm-gaps-title" className="lab-overview__title">还没做、值得做的方向</h2>
        <p className="lab-overview__hint">按优先级排列。每个方向都要先调研、写预注册，再计算；最多 2 个确认候选。</p>
        <ol className="rm-gaps" data-testid="rm-gaps">
          {RESEARCH_GAPS.map(g => (
            <li key={g.title}>
              <strong>{g.title}</strong>：{g.why}
              {g.blocker ? <span className="rm-gaps__blocker">卡在：{g.blocker}</span> : null}
            </li>
          ))}
        </ol>
        <p className="rm-note">做不了（缺付费数据）：{CANNOT_DO.join('；')}。</p>
      </section>

      <PortfolioDiagnosis />
    </div>
  )
}
