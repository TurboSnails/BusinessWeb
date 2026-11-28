import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum } from './LabTable'
import data from './data/range-compression.json'

const C_ROWS = [
  { id: 'C1' as const, name: 'C1 缩量横盘突破', rule: '前一日 40 日振幅 ≤10% 且成交额 MA20≤0.75×MA60，当日收盘突破前 40 日高 → 次日买；高位 20 日缩量横盘或自峰值回撤 15% → 卖' },
  { id: 'C2' as const, name: 'C2 + 突破日放量', rule: '同 C1，且突破日成交额 ≥ 横盘期日均' },
]
const E_ROWS = [
  { id: 'E1' as const, name: 'E1 放宽横盘', rule: 'W=20、振幅 ≤12%、缩量 0.85（诊断用，非确认）' },
  { id: 'E2' as const, name: 'E2 放宽 + 放量', rule: '同 E1，且突破日成交额 ≥ 横盘期日均' },
]

function pp(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  return `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
}

function rho(v: number | null | undefined, n: number): string {
  if (v == null || !Number.isFinite(v) || n < 5) return '—'
  return `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}（n=${n}）`
}

export default function RangeCompressionStudy(): JSX.Element {
  const c1 = data.candidates.C1
  const e1 = data.exploratory.E1
  return (
    <article className="ss-section lab-study" id="lab-range-compression" aria-labelledby="lab-range-compression-title" data-testid="lab-range-compression">
      <p className="lab-status">2026-11-28 · 已完成 · L-048 · C1/C2「{c1.verdict}」 · 不改仓位规则</p>
      <h2 id="lab-range-compression-title">缩量横盘突破：「横有多长，竖有多高」</h2>
      <div className="ss-cover lab-answer" data-testid="lab-range-compression-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          按事先锁死的严格口径（40 日窄幅 + 明显缩量再突破），15 个中证全收益指数上几乎买不到：中位回合数 0。口头里的「横越久涨越多」在仅有的十来次事件里相关为负。放宽参数后全期数字好看，但 2019 年起明显踏空，且天数→收益仍无正相关——不作采用。
        </p>
        <p className="ss-p">
          买：缩量横盘后收盘突破窗内高点，次日收盘成交；卖：高位再缩量横盘，或自峰值回撤 15%。单边成本 0.1%。对照一直满仓。数据与 L-018 同一份指数成交额，不是锁箱。
        </p>
      </div>

      <TableWrap label="确认候选（C1 / C2）" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-range-compression-table">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">全期年化中位<span className="lab-th-sub">策略 / 满仓</span></th>
              <th scope="col" className="num">最大回撤中位<span className="lab-th-sub">策略 / 满仓</span></th>
              <th scope="col" className="num">中位回合 / 信号</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            {C_ROWS.map(({ id, name, rule }) => {
              const c = data.candidates[id]
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}<span className="lab-rule">{rule}</span></th>
                  <td className="num">{pp(c.medianAnnual)} / {pp(c.medianAnnualB0)}</td>
                  <td className="num">{pp(c.medianDd)} / {pp(c.medianDdB0)}</td>
                  <td className="num">{fmtNum(c.medianTrades, 0)} / {fmtNum(c.medianSignals, 0)}</td>
                  <td className="num">{c.medianExposure == null ? '—' : `${(c.medianExposure * 100).toFixed(0)}%`}</td>
                  <td><strong>{c.verdict}</strong></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">「横有多长竖有多高」相关（报告项）</h3>
      <TableWrap label="横盘天数与突破后收益" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-range-compression-corr">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">口径</th>
              <th scope="col" className="num">事件数</th>
              <th scope="col" className="num">天数→20 日 ρ</th>
              <th scope="col" className="num">天数→60 日 ρ</th>
              <th scope="col" className="num">20 日收益中位</th>
              <th scope="col" className="num">60 日收益中位</th>
            </tr>
          </thead>
          <tbody>
            {([...C_ROWS, ...E_ROWS] as const).map(({ id, name }) => {
              const c = id.startsWith('C') ? data.candidates[id as 'C1' | 'C2'] : data.exploratory[id as 'E1' | 'E2']
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}</th>
                  <td className="num">{c.corr.nEvents}</td>
                  <td className="num">{rho(c.corr.rho20, c.corr.n20)}</td>
                  <td className="num">{rho(c.corr.rho60, c.corr.n60)}</td>
                  <td className="num">{c.corr.medFwd20 == null ? '—' : pp(c.corr.medFwd20 * 100)}</td>
                  <td className="num">{c.corr.medFwd60 == null ? '—' : pp(c.corr.medFwd60 * 100)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">探索口径（不作采用）</h3>
      <TableWrap label="放宽参数后的诊断" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-range-compression-explore">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">全期年化<span className="lab-th-sub">策略 / 满仓</span></th>
              <th scope="col" className="num">2019 起年化<span className="lab-th-sub">策略 / 满仓</span></th>
              <th scope="col" className="num">回撤中位</th>
              <th scope="col" className="num">中位回合</th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            {E_ROWS.map(({ id, name, rule }) => {
              const c = data.exploratory[id]
              return (
                <tr key={id}>
                  <th scope="row" className="lab-sticky">{name}<span className="lab-rule">{rule}</span></th>
                  <td className="num">{pp(c.medianAnnual)} / {pp(c.medianAnnualB0)}</td>
                  <td className="num">{pp(c.medianAnnual2019)} / {pp(c.medianAnnualB0_2019)}</td>
                  <td className="num">{pp(c.medianDd)}</td>
                  <td className="num">{fmtNum(c.medianTrades, 0)}</td>
                  <td>{c.verdict}（探索）</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <ul className="ss-list">
        <li>严格口径在宽基指数上太安静：突破日几乎碰不到「刚缩完量又立刻创 40 日新高」。个股池可能更密，本次不做个股。</li>
        <li>探索口径全期年化中位约 {pp(e1.medianAnnual)}、回撤约 {pp(e1.medianDd)}，看起来「浅回撤还多赚」；但 2019 起约 {pp(e1.medianAnnual2019)}，对满仓约 6%，G3 不过——典型的前半段吃肉、后半段踏空。</li>
        <li>天数与后续涨幅相关为负或接近零，「横有多长竖有多高」在这批指数突破事件上站不住。</li>
        <li>按规则放「研究中」，不改仓位；同数据改 W/振幅/缩量倍数的变体冷却至 2027-02-26。</li>
      </ul>
      <p className="ss-note" role="note">
        预注册、脚本与结果在 docs/research/range-compression-2026-11-28/。
      </p>
    </article>
  )
}
