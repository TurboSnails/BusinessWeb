import React from 'react'
import { TableWrap } from '../../components/ui'
import { pct, type TechEtfData } from './data'

/** 权重分档（矩阵底色深浅）：0 / <2% / 2–5% / 5–10% / 10–15% / ≥15% */
export function weightLevel(w: number): number {
  if (w <= 0) return 0
  if (w < 0.02) return 1
  if (w < 0.05) return 2
  if (w < 0.1) return 3
  if (w < 0.15) return 4
  return 5
}

/** 大权重股 × 基金矩阵，加每只基金可展开的前 15 大持仓 */
export default function HoldingsSection({ data }: { data: TechEtfData }): JSX.Element {
  const m = data.matrix
  const funds = data.funds.filter(f => m?.weights[f.symbol])
  return <div className="tec-holdings">
    {m && funds.length > 0 && <>
      <h3 className="tec-sub">大权重股在各基金里占多少</h3>
      <p className="tec-note">取各基金前十大里出现过、单只权重最高的 {m.tickers.length} 只股票；空格 = 不持有。颜色越深权重越高。</p>
      <TableWrap label="大权重股 × 基金权重矩阵" stickyFirst className="tec-matrix-wrap">
        <table className="ui-table tec-matrix">
          <caption className="visually-hidden">大权重股在各基金里的权重</caption>
          <thead><tr><th scope="col">基金</th>{m.tickers.map((t, i) => <th key={t} scope="col" title={m.names[i]}>{t}</th>)}</tr></thead>
          <tbody>{funds.map(f => {
            const h = data.holdings[f.symbol]
            return <tr key={f.symbol} className={f.symbol === data.benchmark ? 'tec-matrix__bench' : undefined}>
              <th scope="row">{f.symbol}{h?.stale && <small title={h.staleReason}>旧</small>}</th>
              {m.weights[f.symbol]!.map((w, i) => <td key={m.tickers[i]} data-level={weightLevel(w)}>{w > 0 ? pct(w, w < 0.1 ? 1 : 0) : ''}</td>)}
            </tr>
          })}</tbody>
        </table>
      </TableWrap>
    </>}
    <h3 className="tec-sub">各基金前 15 大持仓</h3>
    <p className="tec-note">来自各基金公司官网的持仓文件，标出持仓日期。Vanguard 等只按月公布的，日期会比价格旧几周；本次没取到的沿用上一次的文件并标「旧」。</p>
    <div className="tec-holdings__list">
      {data.funds.map(f => {
        const h = data.holdings[f.symbol]
        return <details key={f.symbol} className="tec-hold">
          <summary>
            <strong>{f.symbol}</strong>
            <span className="tec-hold__meta">
              {h ? <>前十 {pct(h.top10, 0)} · {h.count} 只 · {h.asOf ?? '日期不详'}{h.stale && <em>旧</em>}</> : <em>暂无官方持仓</em>}
            </span>
          </summary>
          {h ? <div className="tec-hold__body">
            <ol className="tec-hold__top">
              {h.top.map(x => <li key={x.ticker}>
                <span className="tec-hold__ticker">{x.ticker}</span>
                <span className="tec-hold__name">{x.name}</span>
                <span className="tec-hold__w">{pct(x.weight, 2)}</span>
                <i className="tec-hold__bar" data-level={weightLevel(x.weight)} />
              </li>)}
            </ol>
            {h.sectors && <p className="tec-hold__sectors">行业：{Object.entries(h.sectors).slice(0, 6).map(([k, v]) => `${k} ${pct(v, 0)}`).join('，')}</p>}
            <p className="tec-hold__src">
              来源：{h.sourceUrl ? <a href={h.sourceUrl} target="_blank" rel="noopener noreferrer">{h.source}</a> : h.source}；持仓日期 {h.asOf ?? '文件未标注'}
              {f.symbol !== data.benchmark && data.overlapQqq[f.symbol] !== null && data.overlapQqq[f.symbol] !== undefined && <>；与 QQQ 重合 {pct(data.overlapQqq[f.symbol], 0)}</>}
              {h.stale && <>；本次未取到（{h.staleReason ?? '原因不详'}），显示的是上一次取到的持仓</>}
            </p>
          </div> : <p className="tec-hold__src">基金公司官网本次与以往都没取到可机读的持仓文件，不显示权重（不拿第三方数据凑）。</p>}
        </details>
      })}
    </div>
  </div>
}
