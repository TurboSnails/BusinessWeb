import React from 'react'
import { VERDICT_LEGEND } from './verdict'

/** 可折叠判定图例；选股器 / 证据 / 策略共用 */
export function VerdictLegend({ className = 'fq-verdict-legend' }: { className?: string }): JSX.Element {
  return (
    <details className={className}>
      <summary>判定徽标是什么意思</summary>
      <ul>
        {VERDICT_LEGEND.map(item => (
          <li key={item.label}><strong>{item.label}</strong>：{item.meaning}</li>
        ))}
      </ul>
    </details>
  )
}
