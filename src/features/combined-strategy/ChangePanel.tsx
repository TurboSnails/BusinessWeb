import React from 'react'
import { Details } from '../../components/ui/Details'
import TriggersPanel from './TriggersPanel'
import { DOWNGRADE_NOTE, DOWNGRADE_RULES, changeTimeline, monthText, type ChangeItem } from './decision'
import { formatSharePct, tierLabel, visibleText } from './labels'
import type { CombinedStrategyFile } from './types'

/**
 * 什么时候会变：（a）每月月末的档位与离翻档的距离（复用 TriggersPanel）；
 * （b）前推 / 锁箱到期时间线，日期读监控面板记录；（c）L-107 写好的降级条件，人话版。
 */
export default function ChangePanel({
  data,
  timeline = changeTimeline(),
  outdated = false,
}: {
  data: CombinedStrategyFile
  timeline?: ChangeItem[]
  outdated?: boolean
}): JSX.Element {
  const { current } = data
  const share = formatSharePct(current.equityShare)
  const cell = current.cell

  return (
    <section className="cs-change" id="cs-change" aria-labelledby="cs-change-title" data-testid="cs-change">
      <h2 id="cs-change-title">什么时候会变</h2>
      <p className="cs-lead" data-testid="cs-change-position">
        {outdated ? '上次读数为' : current.official?.tier !== current.macroTier ? '月中预估为' : '现在是'}{tierLabel(current.macroTier)}{share ? `，股票占 ${share}` : ''}
        {cell ? `，九种状态里的「${visibleText(cell.name)}」` : ''}。
        这只是按月调整的那部分钱里的比例。每月月末看一次，档位变了，下个月内调到位。
        {' '}<a href="#cs-position">完整的位置读数</a>
      </p>

      <TriggersPanel embedded />

      <Details foldId="change-a" className="cs-research-fold">
        <summary>哪些研究什么时候出结果 · {timeline.length} 项</summary>
        <p className="cs-muted">这些是唯一真正没见过的数据。到期前不投钱，判过了也只是「可以考虑」，改不改由你定。</p>
        <ol className="cs-timeline" data-testid="cs-change-timeline">
          {timeline.map(item => (
            <li key={`${item.ledger}-${item.date}`} className="cs-timeline__item" data-testid={`cs-change-${item.ledger}`}>
              <span className="cs-timeline__date">{monthText(item.date)}</span>
              <div className="cs-timeline__body">
                <strong className="cs-timeline__name">{item.name}</strong>
                <span className="cs-timeline__decides">{item.decides}</span>
                <span className="cs-small cs-timeline__source">{item.ledger} · {item.source}</span>
              </div>
            </li>
          ))}
        </ol>
      </Details>
      <Details foldId="change-b" className="cs-research-fold">
        <summary>什么情况下该换掉这条规则</summary>
        <ul className="cs-change__rules" data-testid="cs-change-downgrade">
          {DOWNGRADE_RULES.map(line => <li key={line}>{line}</li>)}
        </ul>
        <p className="cs-muted">
          {DOWNGRADE_NOTE}
          <span className="cs-small">（L-107 停用 / 降级条件，2026-11-30 冻结）</span>
        </p>
      </Details>
    </section>
  )
}
