import React from 'react'
import type { TrialGate, WorthRow } from '../../data/toolBlueprints'
import { Sources } from './Sources'

/** 值不值得做：有没有现成的、最大的疑问、看到什么继续和停 */
export function Worth({ rows, testId }: { rows: readonly WorthRow[]; testId: string }): JSX.Element {
  return (
    <dl className="opp-worth" data-testid={testId}>
      {rows.map(r => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.text}{r.sources && <Sources items={r.sources} />}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 一关一关试：每关先写好最多花多少 */
export function TrialGates({ gates, testId }: { gates: readonly TrialGate[]; testId: string }): JSX.Element {
  return (
    <ol className="opp-gates opp-gates--4" data-testid={testId}>
      {gates.map((g, i) => (
        <li key={g.name}>
          <strong>第 {i + 1} 关：{g.name}</strong>
          <p>{g.doing}</p>
          <p><b>最多花：</b>{g.cap}</p>
          <p><b>过：</b>{g.pass}</p>
          <p><b>没过：</b>{g.fail}</p>
        </li>
      ))}
    </ol>
  )
}
