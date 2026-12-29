import React, { useMemo, useState } from 'react'
import { Segmented, TableWrap, type TabItem } from '../../components/ui'
import { arrange, basis, boardName, cashText, cheapFrom, num, pct, profitRatio, vpText, type SortKey } from './model'
import type { Lookthrough, Triple } from './types'

const SORTS: TabItem<SortKey>[] = [
  { id: 'weight', label: '分行业，按权重' },
  { id: 'cheap', label: '最便宜的在前' },
  { id: 'dear', label: '最贵的在前' },
]
/** 第二项是列名下面的小字 */
const COLS: [string, string?][] = [['股票'], ['行业'], ['权重'], ['市盈率', 'PE'], ['正常利润', '÷ 现在利润'], ['可持续 ROE', '净资产收益率'], ['分红率'], ['现金够付', '分红和利息吗'], ['价值比', '中性']]

const BAR_W = 120
/** 0.2–3 倍取对数，1 倍的位置固定，左右能直接比 */
const barX = (v: number): number => 5 + ((Math.log(Math.min(3, Math.max(0.2, v))) - Math.log(0.2)) / (Math.log(3) - Math.log(0.2))) * (BAR_W - 10)

function RangeBar({ vp }: { vp: Triple }): JSX.Element {
  return (
    <svg className="dlt-range" viewBox={`0 0 ${BAR_W} 18`} role="img" aria-label={`保守 ${num(vp[0], 2)}，乐观 ${num(vp[2], 2)}`}>
      <title>{`保守 ${num(vp[0], 2)}，中性 ${num(vp[1], 2)}，乐观 ${num(vp[2], 2)}`}</title>
      <line className="dlt-range__track" x1={5} x2={BAR_W - 5} y1={9} y2={9} />
      <line className="dlt-range__one" x1={barX(1)} x2={barX(1)} y1={1} y2={17} />
      <line className="dlt-range__span" x1={barX(vp[0])} x2={barX(vp[2])} y1={9} y2={9} />
      <circle className="dlt-dot dlt-dot--fair" cx={barX(vp[1])} cy={9} r={4.5} />
    </svg>
  )
}

export default function ConstituentTable({ data }: { data: Lookthrough }): JSX.Element {
  const [sort, setSort] = useState<SortKey>('weight')
  const groups = useMemo(() => arrange(data.constituents, sort), [data, sort])
  return (
    <>
      <p className="dlt-lead">{cheapFrom(data.constituents)}</p>
      <div className="dlt-toolbar">
        <Segmented label="成分股排序" items={SORTS} value={sort} onChange={setSort} />
        <p>价值比 = 估出的价值 ÷ 现价。大于 1 是现价比价值低，竖线就是 1。横条是保守到乐观。单只最低记 0.20，最高记 3。</p>
      </div>
      <TableWrap label="红利低波成分股，可横向滚动" stickyFirst className="dlt-stocks">
        <table className="dlt-table">
          <thead><tr>{COLS.map(([c, more], i) => <th key={c} scope="col" className={i > 1 ? 'is-num' : undefined}>{c}{more && <small>{more}</small>}</th>)}</tr></thead>
          {groups.map(g => {
            const s = data.sectors.find(x => x.board === g.board)
            return (
              <tbody key={g.board ?? 'all'}>
                {g.board && (
                  <tr className="dlt-group"><th colSpan={COLS.length} scope="colgroup"><span className="dlt-pin">
                    <b>{boardName(g.board)}</b> {g.rows.length} 只，占 {pct(g.rows.reduce((sum, r) => sum + r.weight, 0))}
                    {s && <>；价值比 {vpText(s.vp)}；市盈率 {num(s.ttmPe)}，按正常利润 {num(s.normPe)}</>}
                  </span></th></tr>
                )}
                {g.rows.map(r => (
                  <React.Fragment key={r.code}>
                    <tr className="dlt-stock">
                      <th scope="row">{r.name}<small>{r.code}</small></th>
                      <td>{boardName(r.board)}</td>
                      <td className="is-num">{pct(r.weight, 2)}</td>
                      <td className="is-num">{num(r.pe)}</td>
                      <td className="is-num">{pct(profitRatio(r), 0)}</td>
                      <td className="is-num">{pct(r.sustainRoe)}</td>
                      <td className="is-num">{pct(r.payout, 0)}</td>
                      <td className="is-num">{cashText(r)}</td>
                      <td className="is-num"><span className="dlt-vp"><RangeBar vp={r.vp} /><b>{vpText(r.vp[1])}</b></span></td>
                    </tr>
                    <tr className="dlt-basis"><td colSpan={COLS.length}><span className="dlt-pin">{basis(r)}</span></td></tr>
                  </React.Fragment>
                ))}
              </tbody>
            )
          })}
        </table>
      </TableWrap>
    </>
  )
}
