import React from 'react'
import { CAGR_GUARD_PP, CAP_ROWS, SPX_HOLD, pct1, pp1 } from './capComparison'
import './cap-compare.css'

/** 上限 100 / 80 / 70 / 60 对照持有标普；高亮建议值（100%） */
export default function CapComparisonTable({ highlight = 100 }: { highlight?: number }): JSX.Element {
  return (
    <div className="cap-compare__wrap ui-table-wrap" role="region" aria-label="不同上限对照持有标普" tabIndex={0}>
      <table className="cap-compare" data-testid="cap-compare">
        <caption>1973–2026，次月第 3 个交易日成交、按日净值</caption>
        <thead>
          <tr>
            <th scope="col">上限</th>
            <th scope="col" className="num">年化</th>
            <th scope="col" className="num">最大回撤</th>
            <th scope="col" className="num">年化比标普（百分点）</th>
            <th scope="col" className="num">回撤加深（负 = 更浅）</th>
            <th scope="col">年化最多少 {CAGR_GUARD_PP} 个百分点</th>
          </tr>
        </thead>
        <tbody>
          {CAP_ROWS.map(r => (
            <tr key={r.cap} className={r.cap === highlight ? 'is-highlight' : undefined}>
              <th scope="row">{r.cap}%</th>
              <td className="num">{pct1(r.cagr)}</td>
              <td className="num">{pct1(r.maxDd)}</td>
              <td className="num">{pp1(r.dCagrPp)}</td>
              <td className="num">{pp1(r.dDdPp)}</td>
              <td>{r.guardOk ? '守住' : '没守住'}</td>
            </tr>
          ))}
          <tr>
            <th scope="row">持有标普</th>
            <td className="num">{pct1(SPX_HOLD.cagr)}</td>
            <td className="num">{pct1(SPX_HOLD.maxDd)}</td>
            <td className="num">—</td>
            <td className="num">—</td>
            <td>基准</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
