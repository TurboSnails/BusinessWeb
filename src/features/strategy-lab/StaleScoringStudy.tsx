import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/stale-scoring.json'

/** L-118 低频数据超期不计分。数字来自 docs/research/stale-scoring-2026-12-01/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const rate = (v: number | null): string => (v == null ? '—' : `${v.toFixed(1)}%`)
const { replay, outage } = data

export default function StaleScoringStudy(): JSX.Element {
  const r2015 = outage.recent.find(r => r.key === 'outage2015')!
  return (
    <article className="ss-section lab-study" id="lab-stale-scoring" aria-labelledby="lab-stale-scoring-title" data-testid="lab-stale-scoring">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · {data.verdict} · 不改综合策略
      </p>
      <h3 id="lab-stale-scoring-title">数据过期了还算不算分：低频指标超过最长沿用期就不计分</h3>

      <div className="ss-cover lab-answer" data-testid="lab-stale-scoring-answer">
        <p className="ss-cover__summary">
          <strong>不采用，继续沿用最后一个读数。</strong>按真实发布节奏重放 1973–2026 年，{replay.months} 个月里超期的月份是 {replay.monthsWithAnyDrop} 个，回测与现行完全相同（年化 {pct(replay.B.cagr)}、最大回撤 {pct(replay.B.mdd)}）。
          真正会过期的是数据源停更：模拟每项指标各停更 12 个月，「过期就不计分」反而离真实读数更远——热度判错 {rate(outage.H_C1)}，沿用旧值只判错 {rate(outage.H_B)}；
          雷达档位判错 {rate(outage.G_C1)} 对 {rate(outage.G_B)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么研究</strong>：市场雷达有 9 项计分指标，家庭股票占比、家庭现金占比、每股盈利同比是季度数据（现在最新到 6 月 30 日），行业宽度要晚两个月。它们过期后页面只标「读数较旧」，分数照算。
        问题是：超过最长沿用期（季度 200 天、行业宽度 100 天、其余 75 天）后不计分、让其余指标顶上，会不会让结论更可靠？这是数据纪律问题，不是为了多赚。综合策略的仓位只看宏观攻守，不经过雷达计分，所以无论结果如何都不影响仓位。
      </p>

      <h4 className="ss-h3">正常情况下根本不会过期</h4>
      <TableWrap label="各指标最大年龄与沿用期">
        <table className="cs-table" data-testid="lab-stale-scoring-ages">
          <thead>
            <tr>
              <th scope="col">指标</th>
              <th scope="col">频率</th>
              <th scope="col" className="num">最长沿用期</th>
              <th scope="col" className="num">1973–2026 月末最大年龄</th>
              <th scope="col" className="num">余量</th>
            </tr>
          </thead>
          <tbody>
            {data.ages.map(a => (
              <tr key={a.id}>
                <th scope="row">{a.label}</th>
                <td>{a.freq}</td>
                <td className="num">{a.limit} 天</td>
                <td className="num">{a.maxAge} 天</td>
                <td className="num">{a.margin} 天</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        季度数据本来就在季末后约两个半到三个月才公布，月末时最老也只有约 153 天。2025 年政府停摆让美联储家庭资产数据推迟了一个月，年龄也只到约 184 天，仍在 200 天以内。
      </p>

      <h4 className="ss-h3">数据源停更时，沿用旧值更准</h4>
      <TableWrap label="数据中断模拟">
        <table className="cs-table" data-testid="lab-stale-scoring-outage">
          <thead>
            <tr>
              <th scope="col">每项指标各停更 12 个月（{outage.cellsTier.toLocaleString('en-US')} 个月次）</th>
              <th scope="col" className="num">沿用旧值（现行）</th>
              <th scope="col" className="num">过期不计分</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">热度（偏热 / 居中 / 偏冷）判错</th>
              <td className="num">{rate(outage.H_B)}</td>
              <td className="num">{rate(outage.H_C1)}</td>
            </tr>
            <tr>
              <th scope="row">雷达档位判错</th>
              <td className="num">{rate(outage.G_B)}</td>
              <td className="num">{rate(outage.G_C1)}</td>
            </tr>
            <tr>
              <th scope="row">中断期间按雷达持仓的 12 个月收益偏差</th>
              <td className="num">{outage.windowB.toFixed(2)} 个百分点</td>
              <td className="num">{outage.windowC1.toFixed(2)} 个百分点</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>分数变化慢</strong>：每项只有扣 1、0、加 1 三档，估值和家庭配置的位置几个月都不换档，停更一年旧分数多半还是对的。
        </li>
        <li>
          <strong>丢掉一项会打乱权重</strong>：企业债利差独占「流动性」、每股盈利独占「盈利」，丢掉它们整个维度消失；估值只有两项，丢掉市盈率就由股债利差一项说了算。所以 9 项里有 8 项都是沿用更准，只有家庭现金占比持平。
        </li>
        <li data-testid="lab-stale-scoring-recent">
          <strong>近期更明显</strong>：2015 年以后开始的中断，热度判错 {rate(r2015.H_C1)} 对 {rate(r2015.H_B)}，档位判错 {rate(r2015.G_C1)} 对 {rate(r2015.G_B)}。
        </li>
      </ul>

      <h4 className="ss-h3">逐条门槛（防守型 · 数据纪律：回测不差、中断时更准）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-stale-scoring-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">结果</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.id} {g.label}</th>
                <td>{g.pass ? '过' : '不过'}：{g.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-stale-scoring-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">实际重放中触发的月数</th>
              <th scope="col" className="num">热度一致率</th>
              <th scope="col" className="num">中断时档位判错（现行 / 候选）</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.id}>
                <th scope="row">{e.id} {e.label}</th>
                <td className="num">{e.dropMonths ?? '—'}</td>
                <td className="num">{e.heatAgree == null ? '—' : `${e.heatAgree.toFixed(1)}%`}</td>
                <td className="num">{e.G_B == null ? '—' : `${rate(e.G_B)} / ${rate(e.G_C1 ?? null)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        按「季度 4 个月、月度 2 个月」定沿用期（E6），正常发布节奏下就有 {data.explore.find(e => e.id === 'E6')?.dropMonths} 个月要丢掉家庭配置和盈利，那等于改了雷达结构，而不是处理过期数据：最长沿用期必须按真实发布滞后来定。
      </p>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>雷达计分不改，综合策略不改</strong>。更诚实的做法放在页面：逐项写数据日期，超过最长沿用期时写明「已过期仍沿用」与过期天数，并在综合分旁提示几项在沿用旧值。</li>
        <li>1973–2026 年数据已被多项研究用过；本项的依据主要是中断模拟，不依赖收益。用相关序列推断缺口可能更好，但要改冻结规则，没有检验。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/stale-scoring-2026-12-01/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现直接调用生产计分代码，独立重算 {data.replication.n} 个数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：FRED、Shiller、Kenneth R. French Data Library、FINRA、美联储 Z.1。
      </p>
    </article>
  )
}
