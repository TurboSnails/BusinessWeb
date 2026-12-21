import React, { useState } from 'react'
import { TableWrap } from '../../../components/ui'
import { pct, signedPct } from '../model'
import type { RotationPeriod } from '../types'
import { excessOf, rangeText } from './model'

const FIRST = 24

/** 持仓表：每期一行，最新在上；点决策日选中（色带与下方明细同步）；390px 每行变卡片 */
export function PeriodTable({ periods, selected, onSelect, benchLabel }: {
  periods: RotationPeriod[]; selected: number; onSelect: (i: number) => void; benchLabel: string
}): JSX.Element {
  const [all, setAll] = useState(false)
  const order = periods.map((_, i) => i).reverse()
  // 选中的期次在折叠部分里时自动展开，避免选了看不见
  const shown = all || order.length <= FIRST ? order : order.slice(0, FIRST)
  const hidden = order.length - shown.length
  const selectedHidden = hidden > 0 && !shown.includes(selected)
  const rows = selectedHidden ? [...shown, selected] : shown
  return (
    <>
      <TableWrap label="每期持仓（最新在上）" className="skl-table-wrap">
        <table className="cs-table skl-table skl-table--cards" data-testid="rot-periods">
          <thead>
            <tr>
              <th scope="col">决策日</th><th scope="col">持有区间</th><th scope="col" className="num">持仓数</th>
              <th scope="col" className="num">当期收益</th><th scope="col" className="num">{benchLabel}</th><th scope="col" className="num">超额</th><th scope="col" className="num">换手</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(i => {
              const p = periods[i], on = i === selected, ex = excessOf(p)
              return (
                <tr key={`${p.decided}-${i}`} aria-selected={on} data-selected={on ? 'true' : undefined} data-testid={`rot-period-${i}`}>
                  <th scope="row" data-label="决策日"><button type="button" className="skl-link" onClick={() => onSelect(i)} aria-label={`选中 ${p.decided} 这一期`}>{p.decided}</button></th>
                  <td data-label="持有区间">{rangeText(p)}</td>
                  <td className="num" data-label="持仓数">{p.picks.length}</td>
                  <td className="num" data-label="当期收益" data-testid={`rot-ret-${i}`}>{signedPct(p.ret)}</td>
                  <td className="num" data-label={benchLabel} data-testid={`rot-benchret-${i}`}>{signedPct(p.benchRet)}</td>
                  <td className="num" data-label="超额">{signedPct(ex)}</td>
                  <td className="num" data-label="换手" data-testid={`rot-turnover-${i}`}>{p.turnover == null ? '—' : pct(p.turnover, 0)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      {hidden > 0 ? <button type="button" onClick={() => setAll(true)} data-testid="rot-show-all">显示更早的 {hidden} 期</button> : null}
    </>
  )
}
