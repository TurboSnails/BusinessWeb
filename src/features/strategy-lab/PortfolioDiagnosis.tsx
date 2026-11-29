import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/portfolio-diagnosis.json'

type CrisisRow = (typeof data.crisis)[number]
const COLS: Array<{ key: keyof CrisisRow; label: string }> = [
  { key: 'mkt', label: '大盘' },
  { key: 'v22', label: '宏观攻守 v2.2' },
  { key: 'sec', label: '板块轮动*' },
  { key: 'tilt', label: '防守倾斜*' },
  { key: 'sty', label: '风格轮动*' },
  { key: 'mf', label: '管理期货' },
  { key: 'bond', label: '5 年期国债' },
  { key: 'gold', label: '黄金' },
]
const pct = (v: unknown): string => (typeof v === 'number' ? `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v * 100).toFixed(1)}%` : '—')
const tone = (v: unknown): string | undefined => (typeof v === 'number' ? (v < 0 ? 'neg' : v > 0 ? 'pos' : undefined) : undefined)

/** 组合诊断（L-061，描述性）：已通过模块之间是不是真分散。数字来自 docs/research/portfolio-modules-2026-11-29/ui.json */
export default function PortfolioDiagnosis(): JSX.Element {
  const crises = data.crisis.filter(r => r.kind === 'crisis')
  const rates = data.crisis.filter(r => r.kind !== 'crisis')
  const n = data.corr.labels.length
  return (
    <section className="lab-overview pd" aria-labelledby="pd-title" data-testid="portfolio-diagnosis">
      <h2 id="pd-title" className="lab-overview__title">组合诊断：已通过的几块放在一起，是不是真分散</h2>
      <p className="lab-overview__hint">描述，不是检验，也不是推荐（研究登记簿 L-061）。数据到 {data.asOf}。</p>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">{data.summary}</p>
      </div>

      <h3 className="ss-h3">有效独立赌注数</h3>
      <p className="ss-p">把几个模块的收益放在一起，看它们相当于几个互不相关的方向；数值越接近模块个数越分散。括号里是 95% 抽样区间。</p>
      <ul className="ss-list" data-testid="pd-enb">
        {data.enb.map(e => <li key={e.layer}><strong>{e.layer}</strong>：{e.value.toFixed(2)}（{e.ci[0].toFixed(2)}–{e.ci[1].toFixed(2)}）</li>)}
      </ul>
      <p className="ss-p lab-rule">赌注数高主要是因为按「相对大盘的超额」分层计算：三条股票腿的超额波动只有约 2%–8%，组合的涨跌仍主要由股票仓位决定。</p>

      <h3 className="ss-h3">两两相关（全期，各自重叠月份）</h3>
      <TableWrap label="模块两两相关" stickyFirst>
        <table className="cs-table pd-corr" data-testid="pd-corr">
          <thead>
            <tr><th scope="col">模块</th>{data.corr.labels.map(l => <th key={l} scope="col" className="num">{l}</th>)}</tr>
          </thead>
          <tbody>
            {data.corr.labels.map((l, i) => (
              <tr key={l}>
                <th scope="row">{l}</th>
                {Array.from({ length: n }, (_, j) => {
                  const v = data.corr.matrix[i][j]
                  return <td key={j} className="num" data-strength={j === i ? 'self' : Math.abs(v) >= 0.4 ? 'strong' : Math.abs(v) >= 0.2 ? 'mid' : 'weak'}>{j === i ? '—' : v.toFixed(2)}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">历次危机里各模块的表现</h3>
      <p className="ss-p">危机段由规则生成（大盘月末自高点回撤 ≥ 15% 的峰到谷），计算前冻结；另列三次利率冲击。带 * 的三列是相对大盘的累计超额，其余是累计总收益；空格表示该模块没有覆盖整段。</p>
      <TableWrap label="历次危机里各模块的累计收益" stickyFirst>
        <table className="cs-table pd-crisis" data-testid="pd-crisis">
          <thead>
            <tr><th scope="col">区间</th><th scope="col" className="num">月数</th>{COLS.map(c => <th key={c.key} scope="col" className="num">{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {[...crises, ...rates].map((r, i) => (
              <tr key={r.window} className={r.kind !== 'crisis' && i === crises.length ? 'pd-sep' : undefined}>
                <th scope="row">{r.window}</th>
                <td className="num">{r.months}</td>
                {COLS.map(c => <td key={c.key} className="num" data-tone={tone(r[c.key])}>{pct(r[c.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">没纳入的</h3>
      <ul className="ss-list">{data.excluded.map(x => <li key={x.module}><strong>{x.module}</strong>：{x.reason}</li>)}</ul>
      <h3 className="ss-h3">口径与限制</h3>
      <ul className="ss-list">{data.caveats.map(c => <li key={c}>{c}</li>)}</ul>
    </section>
  )
}
