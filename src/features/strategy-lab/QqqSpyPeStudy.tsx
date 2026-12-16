import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import data from './data/qqq-spy-pe.json'

/**
 * L-148 QQQ / SPY 估值差系列（主检验 + 六组延伸）。
 * 数字来自 docs/research/qqq-spy-pe-2026-12-16 各子目录的 CSV（export_ui.py 导出）。
 */

export const QQQ_PE = data
const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`

export default function QqqSpyPeStudy(): JSX.Element {
  const id = 'lab-qqq-spy-pe'
  return (
    <article className="ss-section lab-study" id={id} aria-labelledby={`${id}-title`} data-testid={id}>
      <p className="lab-status">
        {data.asOf} · L-148 · {data.parts.length} 组检验 · 都不支持用估值差择时 · 超预算 · 用户要求 · 不改仓位规则
      </p>
      <h3 id={`${id}-title`}>QQQ 比 SPY 贵得多，是大盘高估的信号吗？估值差、均线与 QQQ 防守七组检验</h3>

      <div className="ss-cover lab-answer" data-testid={`${id}-answer`}>
        <p className="ss-cover__summary">
          <strong>不是。</strong>{data.overall}
        </p>
      </div>

      <p className="ss-p" data-testid={`${id}-caveat`}>
        <strong>数据要打折看</strong>：{data.dataCaveat} 区间：{data.window}。
        均线防守的读数用在<Link to="/invest/strategy">综合策略</Link>页的「QQQ 风险提醒」卡片里，只作背景。
      </p>

      <ol className="lab-qqq-parts" data-testid={`${id}-parts`}>
        {data.parts.map((p, i) => (
          <li key={p.key} data-testid={`${id}-part-${p.key}`}>
            <h4 className="ss-h3">{i + 1}. {p.title}<span className="lab-th-sub">{p.verdict}</span></h4>
            <p className="ss-p"><strong>问</strong>：{p.question}</p>
            <p className="ss-p"><strong>规则</strong>：{p.rule}</p>
            <p className="ss-p"><strong>结果</strong>：{p.takeaway}</p>
            <TableWrap label={p.title}>
              <table className="cs-table" data-testid={`${id}-table-${p.key}`}>
                <thead>
                  <tr>
                    <th scope="col">区间</th>
                    <th scope="col">写法</th>
                    <th scope="col" className="num">年化</th>
                    <th scope="col" className="num">最大回撤</th>
                  </tr>
                </thead>
                <tbody>
                  {p.rows.map((r, j) => (
                    <tr key={`${r.period}-${r.label}-${j}`}>
                      <th scope="row">{j === 0 || p.rows[j - 1].period !== r.period ? r.period : ''}</th>
                      <td>{r.label}{'note' in r && r.note ? <span className="lab-th-sub">{r.note}</span> : null}</td>
                      <td className="num">{pct(r.cagr)}</td>
                      <td className="num">{pct(r.mdd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </li>
        ))}
      </ol>
      <p className="ss-p">各组的复算脚本、逐月记录和审核说明在 <code>docs/research/qqq-spy-pe-2026-12-16/</code>（每个子目录有 README 或 REVIEW）。</p>
    </article>
  )
}
