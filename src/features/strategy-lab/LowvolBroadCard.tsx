// 总览首屏：红利低波＋四宽基择时（L-151 → L-152 深入研究）。L-155 单列再平衡复核。
import threshold from '../../../docs/research/semiannual-2026-12-16/overview.json'
import balance from '../../../docs/research/annual-rebalance-2026-12-16/overview.json'
import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { LB, LB_EX_STRONG_VS_TIMING, LB_NAMES, LB_ROLLING, LB_VARIANTS, currentText, lbCase, type LbRow } from './data/lowvol-broad'
import { RANKING } from './data/strategy-ranking'
import { gapText, gradeLabel } from './data/grade'

const pct = (n: number): string => `${n.toFixed(2)}%`.replace('-', '−')
const pair = (r: LbRow): string => `${pct(r.ann)} / ${pct(r.dd)}`
const mark = (ok: boolean): string => (ok ? '✓' : '✗')
const ROWS = ['hold', 'timing', 'lv', 'lvHold', 'base', 'cash15', 'yearCash'] as const

export default function LowvolBroadCard({ onOpen }: { onOpen(rankId: string): void }): JSX.Element {
  const rank = RANKING.find(r => r.id === 'l152')!
  const s2020 = lbCase(2020)
  const s2023 = lbCase(2023)
  const stress = lbCase(2020, 0.002)
  const recent = lbCase(2025)
  const ex = LB.exStrong.rows
  const base = s2020.rows.base
  const d = LB.diagnostics
  const baseRoll = LB_ROLLING.passes.base
  const combined = s2020.rows.yearCash
  return (
    <section className="lab-overview lab-lowvol" aria-labelledby="lab-lowvol-title" data-testid="lab-lowvol-broad">
      <h2 id="lab-lowvol-title" className="lab-basket__title">
        红利低波＋四宽基择时
        <span className="lab-grade" data-minus="true" data-testid="lab-lowvol-grade">{gradeLabel(rank)}</span>
        <span className="lab-basket__tiers">L-151 → L-152 深入研究 · 探索，不改仓位</span>
      </h2>
      <p className="lab-overview__hint" data-testid="lab-lowvol-answer">
        <strong>两项改动值得继续验证。</strong>
        L-152 原方案初始一半 512890、一半按规则④择时四只宽基，之后不再平衡，空仓资金不计息。{s2020.start.slice(0, 7)} 起年化 {pct(base.ann)}、回撤 {pct(base.dd)}，
        规则④ {pair(s2020.rows.timing)}。六个预设改动里，「{LB.qualified.map(k => LB_NAMES[k]).join('、')}」四条筛选全过，
        两项合用，年化 {pct(combined.ann)}，较原方案多 {combined.vs.base.dR.toFixed(2)} 个百分点，最大回撤 {pct(combined.dd)}。空仓收益为固定假设。
        但去掉 {LB.exStrong.cut[0].slice(0, 7)}～{LB.exStrong.cut[1].slice(0, 7)} 红利强势期后，原方案对规则④年化少 {Math.abs(LB_EX_STRONG_VS_TIMING.dR).toFixed(2)} 个百分点，被护栏挡住。
      </p>

      <p className="lab-overview__hint" data-testid="lab-threshold-details">
        <strong>半年检查、偏离 3 个百分点 · L-156 降频观察</strong>　回测在每年 6 月和 12 月末检查红利低波占比，低于 47% 或高于 53% 才在下个交易日恢复各半。
        总览按收盘成交，调仓从 {balance.semi.trades} 次降至 {threshold.close.count} 次。{balance.windows} 个滚动三年窗口中，{threshold.wins} 个年化收益高于固定半年方案。
        若按前一日收盘确定金额、次日开盘成交，调仓 {threshold.opening.trades} 次，年化 {pct(threshold.opening.ann)}，最大回撤 {pct(threshold.opening.dd)}。
        这一写法仅达到降频条件，未达到研究设定的收益与回撤门槛。作者的模拟方案仍每年恢复比例。
      </p>

      <p className="lab-overview__hint" data-testid="lab-rebalance-details">
        <strong>固定半年再平衡 · L-155 探索</strong>　回测在每年 1 月和 7 月首个交易日收盘恢复两部分各半，保留四只宽基账户之间的相对比例。
        在 {balance.windows} 个滚动三年窗口中，半年方案有 {balance.wins} 个年化跑赢年度方案。空仓不计息，单边成本 0.1%。半年调仓 {balance.semi.trades} 次，较每年 1 月调仓年化多 {balance.semi.dR.toFixed(2)} 个百分点。
        截至 2025 年底只多 {balance.through2025.toFixed(3)} 个百分点。两种方案都推迟 5 个交易日执行，全期年化差缩至 {balance.delayed.toFixed(3)} 个百分点。
      </p>

      <TableWrap label="红利低波＋四宽基择时的主要对照">
        <table className="cs-table lab-table" data-testid="lab-lowvol-table">
          <thead>
            <tr>
              <th>年化 / 最大回撤</th>
              <th>{s2020.start.slice(0, 4)} 年起</th>
              <th>{s2023.start.slice(0, 4)} 年起</th>
              <th>成本翻倍</th>
              <th>剔除红利强势期</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(k => (
              <tr key={k} data-key={k}>
                <th>{k === 'base' ? <strong>{LB_NAMES[k]}</strong> : LB_NAMES[k]}</th>
                <td>{pair(s2020.rows[k])}</td>
                <td>{pair(s2023.rows[k])}</td>
                <td>{pair(stress.rows[k])}</td>
                <td>{pair(ex[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <details className="lab-evaluation" data-testid="lab-lowvol-screen">
        <summary>六个改动逐条筛选 · {LB.qualified.length} 个合格</summary>
        <p>① 2020、2023 年起两种成本对原方案过线；② 同样场景对规则④和持有四宽基过线；③ 滚动 36 个月对规则④过线段数不少于原方案（{baseRoll.timing}/{LB_ROLLING.windows}）；④ 剔除红利强势期后对原方案过线。</p>
        <TableWrap label="六个改动的筛选结果">
          <table className="cs-table lab-table">
            <thead><tr><th>改动</th><th>{s2020.start.slice(0, 4)} 年起</th><th>①</th><th>②</th><th>③</th><th>④</th></tr></thead>
            <tbody>
              {LB_VARIANTS.map(k => {
                const s = LB.screen[k]
                return (
                  <tr key={k} data-testid={`lab-lowvol-variant-${k}`}>
                    <th>{LB_NAMES[k]}</th>
                    <td>{pair(s2020.rows[k])}</td>
                    <td>{mark(s.vsBase)}</td>
                    <td>{mark(s.vsRefs)}</td>
                    <td>{LB_ROLLING.passes[k].timing} {mark(s.rolling)}</td>
                    <td>{mark(s.exStrong)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableWrap>
        <p>两项合用{LB.screen.yearCash.qualified ? '通过' : '未通过'}四条筛选，滚动对规则④过线 {LB_ROLLING.passes.yearCash.timing}/{LB_ROLLING.windows} 段。剔除强势期后仍落后规则④ {Math.abs(ex.yearCash.vs.timing.dR).toFixed(2)} 个百分点。计息只用于模拟，规则④对照仍按空仓零收益计算。</p>
      </details>

      <ul className="lab-overview__hint lab-lowvol__notes" data-testid="lab-lowvol-notes">
        <li>已按分红及份额折算事件复权。同期同平均仓位（{Math.round(d.baseAvgExposure * 100)}%）的「512890 + 现金」为 {pct(d.lvCash.ann)} / {pct(d.lvCash.dd)}，组合多 {d.baseVsLvCash.dR.toFixed(2)} 个百分点；两条腿日收益相关 {d.corrLvTiming.toFixed(2)}。</li>
        <li>2025 年起重新等分起步：{pair(recent.rows.base)}，规则④ {pair(recent.rows.timing)}，年化少 {Math.abs(recent.rows.base.vs.timing.dR).toFixed(1)} 个百分点，在护栏内（L-151 的 −1.160 来自沿用漂移后的权重）。</li>
        <li>滚动 36 个月共 {LB_ROLLING.windows} 段：对规则④过线 {baseRoll.timing} 段，对单持 512890 只有 {baseRoll.lv} 段。窗口重叠，不是独立样本。</li>
        <li>每年恢复各半单独使用时，剔除强势期后年化仅多 {ex.yearly.vs.base.dR.toFixed(2)} 个百分点，回撤加深 {ex.yearly.vs.base.dD.toFixed(2)} 个百分点。不把空仓资金改持红利低波（收益高但回撤深 {s2020.rows.idleLv.vs.base.dD.toFixed(1)} 个百分点）。窗口不含 2008，红利低波指数长史最深约 −66%。</li>
        <li data-testid="lab-lowvol-current">原方案在回测末日的模拟持仓。{currentText()}</li>
        {gapText(rank) ? <li className="lab-grade__gap">证据不足：{gapText(rank)}</li> : null}
      </ul>

      <p className="lab-overview__hint">
        <button type="button" className="lab-textbtn" onClick={() => onOpen('l152')} data-testid="lab-lowvol-open">分档理由 →</button>
        {' '}
        <Link className="lab-textbtn" to="?tab=vol#lab-optimization" data-testid="lab-lowvol-l151">L-151 五组改动和 26 个场景 →</Link>
      </p>
    </section>
  )
}
