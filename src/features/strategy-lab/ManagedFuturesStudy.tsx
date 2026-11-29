import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/managed-futures.json'

/** L-055 管理期货作 M13 卫星：通过（历史）。数字来自 docs/research/managed-futures-2026-11-28/ui.json（独立第二实现逐项一致） */
export default function ManagedFuturesStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-managed-futures" aria-labelledby="lab-managed-futures-title" data-testid="lab-managed-futures">
      <p className="lab-status">{data.date} · 通过（历史）· 独立第二实现逐项一致 · 不改仓位规则</p>
      <h2 id="lab-managed-futures-title">在「按收益目标 × 1.3」之上加一块管理期货</h2>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">{data.summary}</p>
      </div>

      <p className="ss-p">
        管理期货（趋势跟踪）基金同时做多做空几十种期货，大跌时常常赚钱。问题是：在美股「按收益目标」配置（宏观攻守每档 × 1.3，最多 130%）之上，用剩下的额度放最多 15% 管理期货（总暴露不超过 1.3 倍；进攻档时额度用满、不放），
        能不能多赚又不明显多亏？用 AQR 公开的时间序列动量因子（58 个期货与远期合约）代表管理期货，1987–2026 年按月计算，扣 1.5%/年费用。
      </p>

      <ul className="ss-list" data-testid="lab-managed-futures-facts">
        {data.keyFacts.map(f => <li key={f.label}><strong>{f.label}</strong>：{f.value}</li>)}
      </ul>

      <TableWrap label="管理期货卫星与对照">
        <table className="cs-table" data-testid="lab-managed-futures-table">
          <thead>
            <tr>
              <th scope="col">配置（1987-01 至 2026-05）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">1987–2009 增量</th>
              <th scope="col" className="num">2010–2026 增量</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.label} className={i === 0 ? 'is-highlight' : undefined}>
                <th scope="row">{r.label}</th>
                <td className="num">{r['年化']}</td>
                <td className="num">{r['最大回撤']}</td>
                <td className="num">{r['夏普']}</td>
                <td className="num">{r['1987–2009 增量']}</td>
                <td className="num">{r['2010–2026 增量']}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p lab-rule">增量 = 相对表中「增量相对」一栏的基准（C1、C2 对 M13，E1 对现行 v2.2）每年多出的年化。</p>

      <h3 className="ss-h3">必须先知道的限制</h3>
      <ul className="ss-list">
        {data.caveats.map(c => <li key={c}>{c}</li>)}
      </ul>
      <p className="ss-p lab-rule">登记簿 L-055 · {data.attribution}。只展示汇总统计，不展示月度序列。</p>
    </article>
  )
}
