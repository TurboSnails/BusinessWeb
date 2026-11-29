import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/weekly-decision.json'

/** L-050 每周定档 vs 每月定档：描述性报告（不判定）。数字来自 docs/research/weekly-decision-2026-11-28/ui.json */
export default function WeeklyDecisionStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-weekly-decision" aria-labelledby="lab-weekly-decision-title" data-testid="lab-weekly-decision">
      <p className="lab-status">{data.date} · {data.statusText} · 维持按月</p>
      <h2 id="lab-weekly-decision-title">综合策略每周定档，对比现行按月</h2>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">{data.summary}</p>
      </div>

      <p className="ss-p">
        你提出想「按周调仓」。独立审稿认为这项检验做不出有意义的判定：1959–1972 年缺每周更新的宏观数据，1973 年以后的数据还在冷却期内（到 2027-02-23）。
        所以只出描述：在 1959–1972 年比较按月与两种按周写法（K1 每周全部重算；K2 每月定一次、月中只允许降档），1973 年以后只数换档次数、不算收益。
      </p>

      <ul className="ss-list" data-testid="lab-weekly-decision-facts">
        {data.keyFacts.map(f => <li key={f.label}><strong>{f.label}</strong>：{f.value}</li>)}
      </ul>

      <TableWrap label="1959–1972 年按周与按月对照">
        <table className="cs-table" data-testid="lab-weekly-decision-table">
          <thead>
            <tr>
              <th scope="col">规则（1959–1972）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">换档 / 年</th>
              <th scope="col" className="num">换手 / 年</th>
              <th scope="col" className="num">5 段急跌合计</th>
              <th scope="col" className="num">5 段反弹合计</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map(r => (
              <tr key={r.rule}>
                <th scope="row">{r.rule}</th>
                <td className="num">{r['年化']}</td>
                <td className="num">{r['最大回撤'].replace('-', '−')}</td>
                <td className="num">{r['换档每年'].toFixed(1)}</td>
                <td className="num">{r['换手每年']}</td>
                <td className="num">{r['急跌段合计'].replace('-', '−')}</td>
                <td className="num">{r['反弹段合计']}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="1973–2026 年只数换档">
        <table className="cs-table" data-testid="lab-weekly-decision-counts">
          <thead>
            <tr>
              <th scope="col">规则（1973–2026，只计数）</th>
              <th scope="col" className="num">换档</th>
              <th scope="col" className="num">换档 / 年</th>
              <th scope="col" className="num">35 天内又换回</th>
              <th scope="col" className="num">换手 / 年</th>
            </tr>
          </thead>
          <tbody>
            {data.counts1973.map(r => (
              <tr key={r.rule}>
                <th scope="row">{r.rule}</th>
                <td className="num">{r['换档']}</td>
                <td className="num">{r['换档每年'].toFixed(1)}</td>
                <td className="num">{r['反复换档']}</td>
                <td className="num">{r['换手每年']}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">为什么不算证据</h3>
      <ul className="ss-list">
        {data.caveats.map(c => <li key={c}>{c}</li>)}
      </ul>
      <p className="ss-p lab-rule">登记簿 L-050 · 完整报告见仓库 docs/research/weekly-decision-2026-11-28/REPORT.md。</p>
    </article>
  )
}
