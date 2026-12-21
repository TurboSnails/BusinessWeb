import React from 'react'
import { TableWrap } from '../../components/ui'
import { EXEC_AT_LABEL, fmtPrice, pct, positionAt, SEGMENT_LABEL, SIDE_LABEL, signedPct, STATUS_LABEL, tradeDay } from './model'
import type { PositionPoint, TradeEvent } from './types'

/** 逐笔表（最新在上）：点日期定位到图；收益记在卖出笔上（买入笔写「见卖出笔」）；窄屏每行变成卡片 */
export function TradeTable({ trades, positions, selected, onSelect, showCode = false, legMode = false }: {
  trades: TradeEvent[]; positions?: PositionPoint[]; selected: number[]; onSelect: (i: number) => void
  /** 多腿「全部腿」：加一列腿（代码） */
  showCode?: boolean
  /** 多腿：仓位列写这一腿成交后的权重（positions 是组合总暴露，不能拿来当某一腿的仓位） */
  legMode?: boolean
}): JSX.Element {
  const order = trades.map((_, i) => i).reverse()
  return (
    <TableWrap label="逐笔买卖（最新在上）" className="skl-table-wrap">
      <table className="cs-table skl-table skl-table--cards" data-testid="kline-trades">
        <thead>
          <tr>
            <th scope="col">信号日</th>{showCode ? <th scope="col">腿</th> : null}<th scope="col">成交日</th><th scope="col">动作</th><th scope="col" className="num">价格</th>
            <th scope="col" className="num">仓位</th><th scope="col" className="num">这段收益</th><th scope="col" className="num">一直持有</th><th scope="col">原因</th>
          </tr>
        </thead>
        <tbody>
          {order.map(i => {
            const t = trades[i]
            const after = legMode && t.legs?.length ? t.legs[0].weight : t.exec ? positionAt(positions, t.exec) ?? t.targetWeight ?? null : t.targetWeight ?? null
            const on = selected.includes(i)
            const noRet = t.ret == null && t.side === 'buy'
            return (
              <tr key={`${t.signal}-${i}`} aria-selected={on} data-selected={on ? 'true' : undefined} data-testid={`kline-trade-${i}`}>
                <th scope="row" data-label="信号日"><button type="button" className="skl-link" onClick={() => onSelect(i)} aria-label={`定位到 ${tradeDay(t)} ${SIDE_LABEL[t.side]}`}>{t.signal}</button></th>
                {showCode ? <td data-label="腿">{t.legs?.[0]?.code ?? '—'}</td> : null}
                <td data-label="成交日">{t.exec ? `${t.exec}${t.execAt ? `（${EXEC_AT_LABEL[t.execAt]}）` : ''}` : STATUS_LABEL[t.status]}</td>
                <td data-label="动作">{SIDE_LABEL[t.side]}{t.status !== 'filled' && t.exec ? `（${STATUS_LABEL[t.status]}）` : ''}<span className="lab-th-sub">{SEGMENT_LABEL[t.segment]}</span></td>
                <td className="num" data-label="价格">{fmtPrice(t.price)}</td>
                <td className="num" data-label={t.status === 'filled' ? '仓位' : '目标仓位'}>{after == null ? '—' : pct(after, 0)}</td>
                <td className="num" data-label="这段收益" data-testid={`kline-ret-${i}`}>{noRet ? '见卖出笔' : signedPct(t.ret)}</td>
                <td className="num" data-label="一直持有" data-testid={`kline-benchret-${i}`}>{noRet ? '见卖出笔' : signedPct(t.benchRet)}</td>
                <td className="skl-table__why" data-label="原因">{t.reason}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableWrap>
  )
}
