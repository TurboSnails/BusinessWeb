import React from 'react'
import { Link } from 'react-router-dom'
import { REMOVED, TOP_CRITERIA, TOP_MASTERS } from '../top'

export const TOP_MASTERS_SORT_NOTE =
  '排序按综合水平：长期业绩 × 持续时间 × 风险控制。'

export default function TopHeader(): JSX.Element {
  return (
    <header className="page-head tm-head">
      <h1>六位顶级投资人怎么看周期</h1>
      <p>本站按 <span className="nowrap-unit">{TOP_MASTERS.length} 位</span>投资人公开讲过的方法看最新数据。今天不用据此调整持股。</p>
      <details className="tm-removed">
        <summary>这些投资人是怎么选的</summary>
        <p>{TOP_CRITERIA} {TOP_MASTERS_SORT_NOTE}</p>
        <ul>
          {REMOVED.map(item => (
            <li key={item.name}>
              <strong>{item.name}</strong>
              ：
              {item.reason}
            </li>
          ))}
        </ul>
      </details>
      <p>
        <Link to="/invest/macro-masters">查看九位完整版</Link>
      </p>
    </header>
  )
}
