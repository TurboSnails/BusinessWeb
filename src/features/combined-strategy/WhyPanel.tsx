import React from 'react'
import CaliberTable from './CaliberTable'
import { visibleText } from './labels'
import type { CombinedStrategyFile } from './types'

/** showCaliber：决定页把回撤口径表放进「证据有多硬」，这里不再重复 */
export default function WhyPanel({ data, showCaliber = true }: { data: CombinedStrategyFile; showCaliber?: boolean }): JSX.Element {
  return (
    <section className="cs-why" id="cs-why" aria-labelledby="cs-why-title">
      <h2 id="cs-why-title">为什么这么做</h2>
      <p className="cs-lead" data-testid="cs-why-lead">
        下面四条是这套做法的依据，每条后面是 1973 年以来的数据。
      </p>
      <ol className="cs-why__list" data-testid="cs-why-list">
        {data.rationale.map(item => (
          <li key={item.title} className="cs-why__item" data-testid={`cs-why-${item.title}`}>
            <h3 className="cs-why__title">{item.title}</h3>
            <p className="cs-why__theory">{visibleText(item.theory)}</p>
            <p className="cs-why__evidence">{visibleText(item.evidence)}</p>
          </li>
        ))}
      </ol>
      {showCaliber ? <CaliberTable data={data} /> : null}
    </section>
  )
}
