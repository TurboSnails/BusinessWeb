import React from 'react'
import { TableWrap } from '../../components/ui'
import { formatNum2, formatPct1, visibleText } from './labels'
import type { CombinedStrategyFile } from './types'

/**
 * 回撤主口径（TODO 5.7）：次月第 3 个交易日收盘成交、按日净值。
 * 同一策略的其他回撤数字（按周记账、月均价）在这里并列并标明口径，页面其他地方引用回撤都以主口径为准。
 */
export default function CaliberTable({ data }: { data: CombinedStrategyFile }): JSX.Element | null {
  const caliber = data.caliber
  if (!caliber?.rows?.length) return null
  const strategy = caliber.rows.find(row => row.id === 'strategy')
  const weeklyMacro = data.weekly?.rows?.find(row => row.id === 'macro')?.full
  const monthlyMacro = data.fusion.rows.find(row => row.id === 'macro')?.full
  const others = [
    strategy ? `同一成交时点按月记账 ${formatPct1(strategy.maxDdMonthly)}` : null,
    weeklyMacro ? `按周记账（标普日线、月度股息分摊）${formatPct1(weeklyMacro.maxDd)}` : null,
    monthlyMacro ? `月均价（宏观攻守页与下方融合检验的月度口径）${formatPct1(monthlyMacro.maxDd)}` : null,
  ].filter(Boolean)
  return (
    <div className="cs-caliber" id="cs-caliber" data-testid="cs-caliber">
      <h3 className="cs-subhead">回撤按哪个口径（主口径：{caliber.label}）</h3>
      <TableWrap label="回撤主口径" className="cs-fusion__scroll">
        <table className="cs-table" data-testid="cs-caliber-table">
          <thead>
            <tr>
              <th scope="col">方案</th>
              <th scope="col">年化</th>
              <th scope="col">最大回撤（按日）</th>
              <th scope="col">发生在</th>
              <th scope="col">夏普（按月）</th>
            </tr>
          </thead>
          <tbody>
            {caliber.rows.map(row => (
              <tr key={row.id} data-row={row.id} className={row.id === 'strategy' ? 'is-highlight' : undefined}>
                <th scope="row">{row.label}</th>
                <td className="num">{formatPct1(row.cagr)}</td>
                <td className="num">{formatPct1(row.maxDd)}</td>
                <td>{row.period ?? '—'}</td>
                <td className="num">{visibleText(formatNum2(row.sharpe))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="cs-muted" data-testid="cs-caliber-note">
        信号 {caliber.signals}，档位规则不变，只把成交放在能看到定档之后（次月第 3 个美股交易日收盘），回撤按每天的净值算；
        股票上限 100%，也就是 2026-12-06 起的建议值（不设上限）；自设上限 70% 约为 −24%。
        {others.length ? <> 同一策略的其他口径都会把回撤算浅，只作对照：{others.join('；')}。</> : null}
        {' '}出处：{caliber.source}。
      </p>
    </div>
  )
}
