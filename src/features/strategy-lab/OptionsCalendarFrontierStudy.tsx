import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/options-calendar-frontier.json'

/** L-133 期权、情绪、日历效应与恐慌事件族前沿复查。数字来自 docs/research/options-calendar-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2 } = data

export default function OptionsCalendarFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-options-calendar-frontier" aria-labelledby="lab-options-calendar-frontier-title" data-testid="lab-options-calendar-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {C1.verdict}、C2 {C2.verdict} · 探索 {data.explore.length} 格不能采用 · 不改综合策略
      </p>
      <h3 id="lab-options-calendar-frontier-title">{data.title}</h3>

      <div className="ss-cover lab-answer" data-testid="lab-options-calendar-frontier-answer">
        <p className="ss-cover__summary">
          <strong>{data.headline}</strong>
          {data.answer}
        </p>
      </div>

      <p className="ss-p"><strong>做法</strong>：{data.method}</p>

      <h4 className="ss-h3">确认候选：换一批国家的「五月卖出半仓」（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="等权组合与持有对比">
        <table className="cs-table" data-testid="lab-options-calendar-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {C2.mainRows.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="逐市场结果">
        <table className="cs-table" data-testid="lab-options-calendar-frontier-markets">
          <thead>
            <tr>
              <th scope="col">市场</th>
              <th scope="col" className="num">持有年化</th>
              <th scope="col" className="num">半仓年化</th>
              <th scope="col" className="num">持有回撤</th>
              <th scope="col" className="num">半仓回撤</th>
              <th scope="col">三条都满足</th>
            </tr>
          </thead>
          <tbody>
            {data.markets.map(m => (
              <tr key={m.code}>
                <th scope="row">{m.zh}</th>
                <td className="num">{pct(m.hCagr)}</td>
                <td className="num">{pct(m.sCagr)}</td>
                <td className="num">{pct(m.hMdd)}</td>
                <td className="num">{pct(m.sMdd)}</td>
                <td>{m.pass ? '是' : '否'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">门槛逐条</h4>
      <TableWrap label="门槛表">
        <table className="cs-table" data-testid="lab-options-calendar-frontier-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 逐市场计数（需 ≥ {C1.X} / {C1.N}）</th>
              <th scope="col">C2 等权组合</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.label}</th>
                <td>{g.c1}</td>
                <td>{g.c2}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">近期表现（只报告）</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-options-calendar-frontier-recent">
          <thead>
            <tr>
              <th scope="col">起点</th>
              <th scope="col" className="num">C1 达标市场数</th>
              <th scope="col" className="num">C2 年化差</th>
              <th scope="col" className="num">C2 回撤差</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.from}>
                <th scope="row">{r.from} 起</th>
                <td className="num">{r.c1Count} / {C1.N}</td>
                <td className="num">{pts(r.c2dCagr)}</td>
                <td className="num">{pts(r.c2dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <ul className="ss-list" data-testid="lab-options-calendar-frontier-frontier">
        {data.frontier.map(f => (
          <li key={f.id}><strong>{f.title}</strong>：{f.line}</li>
        ))}
      </ul>

      <h4 className="ss-h3">探索网格（探索，不能采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-options-calendar-frontier-explore">
          <thead>
            <tr>
              <th scope="col">格子</th>
              <th scope="col">对应研究</th>
              <th scope="col">看到了什么</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.id}>
                <th scope="row">{x.id} {x.label}</th>
                <td>{x.study}</td>
                <td>{x.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">保留意见</h4>
      <ul className="ss-list" data-testid="lab-options-calendar-frontier-caveats">
        {data.caveats.map(c => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </article>
  )
}
