import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/predictor-zoo-us.json'

/** L-090 美股大盘收益预测变量全集 + 组合预测。数字来自 docs/research/predictor-zoo-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H, CONST_C2 } = data.main
const G1 = data.gates.C1
const G2 = data.gates.C2
const pool = data.pools.find(p => p.id === 'POOL')!
const tech = data.pools.find(p => p.id === 'TECH_CT')!
const kitchen = data.pools.find(p => p.id === 'KITCHEN')!
const x2 = data.explore.find(e => e.id === 'X2')!
const x5b = data.explore.find(e => e.id === 'X5b')!
const x6a = data.explore.find(e => e.id === 'X6a')!
const x8 = data.explore.find(e => e.id === 'X8')!
const c87 = data.crisis.find(c => c.peak === '1987-08')!

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 组合预测偏低时降一档 · 防守型', s: C1 },
  { key: 'C2', label: 'C2 组合预测偏高时升一档 · 进攻型', s: C2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'CONST_C2', label: `参照：一直持有 ${CONST_C2.avgEquity.toFixed(0)}% 股票（与 C2 平均仓位相同）`, s: CONST_C2 },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]

type Gate = typeof G1

function GateTable({ g, title, testId }: { g: Gate; title: string; testId: string }): JSX.Element {
  return (
    <TableWrap label={title}>
      <table className="cs-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">{title}</th>
            <th scope="col">结果</th>
          </tr>
        </thead>
        <tbody>
          {g.rows.map(r => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              <td>{r.pass ? '过' : '不过'}：{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

export default function PredictorZooUsStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-predictor-zoo-us" aria-labelledby="lab-predictor-zoo-us-title" data-testid="lab-predictor-zoo-us">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {G1.verdict}、C2 {G2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-predictor-zoo-us-title">几十个预测变量合起来，能不能帮综合策略升降一档（美股）</h3>

      <div className="ss-cover lab-answer" data-testid="lab-predictor-zoo-us-answer">
        <p className="ss-cover__summary">
          <strong>没有找到比现行更好的写法，两个候选都不通过。</strong>把估值、利率、利差、通胀和均线等 22 个读数各自预测下个月收益、再取平均（文献里最稳的「组合预测」），
          偏高时把现行升一档（进攻型）：{data.window.start} 至 {data.window.end} 年化 {pct(C2.cagr)}，现行 {pct(B.cagr)}，只多 {pts(C2.cagr - B.cagr)} 个百分点（要求 1 个）；
          最大回撤 {pct(C2.mdd)}，比现行（{pct(B.mdd)}）深 {(B.mdd - C2.mdd).toFixed(2)} 个百分点，超过 3 个百分点容差。偏低时降一档（防守型）回撤只浅
          {' '}{(C1.mdd - B.mdd).toFixed(2)} 个百分点（要求 3 个），晚一个月执行就没有效果。组合预测 1950–2014 年确实比历史平均准一点，但 2015–2025 年也失效了（样本外 R² {pct(pool.P3)}）。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：Goyal 与 Welch 的经典论文（2008，2024 年更新）发现，几十个「能预测股市」的变量在样本外大多比不过简单的历史平均；后来的研究发现把它们的预测取平均会稳一些，
        宏观变量和均线又能互补。这里用 Goyal 个人主页公开的月度数据（截至 {data.dataEnd}），14 个宏观变量 + 8 个均线 / 动量信号，每个月只用当时能拿到的数据重新估计（盈利晚 3 个月、通胀晚 1 个月才算拿到）。
        站内以前已经否掉估值择时（L-001 / 002）、利差（L-022）、流动性（L-033），所以单个变量这里只作描述，候选只用「22 个一起平均」这个新信号。预注册在做任何回归之前提交。
      </p>

      <h4 className="ss-h3">第一步：每个变量单独预测，比历史平均好多少（样本外 R²，%）</h4>
      <TableWrap label="22 个变量的样本外 R²">
        <table className="cs-table" data-testid="lab-predictor-zoo-us-vars">
          <thead>
            <tr>
              <th scope="col">变量</th>
              <th scope="col" className="num">1950–1999</th>
              <th scope="col" className="num">2000–2014</th>
              <th scope="col" className="num">2015–2025</th>
              <th scope="col" className="num">全期</th>
              <th scope="col">站内已用</th>
            </tr>
          </thead>
          <tbody>
            {data.variables.map(v => (
              <tr key={v.id}>
                <th scope="row">{v.label}</th>
                <td className="num">{pts(v.P1)}</td>
                <td className="num">{pts(v.P2)}</td>
                <td className="num">{pts(v.P3)}</td>
                <td className="num">{pts(v.ALL)}</td>
                <td>{v.old ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <TableWrap label="组合预测的样本外 R²">
        <table className="cs-table" data-testid="lab-predictor-zoo-us-pools">
          <thead>
            <tr>
              <th scope="col">合起来的方式</th>
              <th scope="col" className="num">1950–1999</th>
              <th scope="col" className="num">2000–2014</th>
              <th scope="col" className="num">2015–2025</th>
              <th scope="col" className="num">全期</th>
            </tr>
          </thead>
          <tbody>
            {data.pools.map(p => (
              <tr key={p.id}>
                <th scope="row">{p.label}</th>
                <td className="num">{pts(p.P1)}</td>
                <td className="num">{pts(p.P2)}</td>
                <td className="num">{pts(p.P3)}</td>
                <td className="num">{pts(p.ALL)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>读法</strong>：正数表示比「过去所有月份的平均收益」预测得更准；月度收益噪声很大，0.5% 就算有用。</li>
        <li><strong>论文结论在这份数据上重现</strong>：单个变量大多是负的；22 个一起平均 1950–1999、2000–2014 两段都是正的（{pts(pool.P1)}、{pts(pool.P2)}），把 14 个宏观变量塞进同一个回归最差（全期 {pts(kitchen.ALL)}）。</li>
        <li data-testid="lab-predictor-zoo-us-recent">
          <strong>最近一段失效</strong>：2015–2025 年组合 {pts(pool.P3)}，8 个均线 / 动量信号全部为负（技术组合 {pts(tech.P3)}，而 2000–2014 年是 {pts(tech.P2)}）；
          估值类全部 −1% 到 −3%。这十年组合有 {data.dSharePos.P3}% 的月份「偏高」，主要因为牛市里价格一直在均线上方。
        </li>
        <li>卖空兴趣（Rapach 等 2016，文献里最强的变量之一）免费数据只有用到了未来信息的版本，不能检验；即便这样，2015 年前也没有预测力。</li>
      </ul>

      <h4 className="ss-h3">第二步：用组合预测给现行升降一档</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-predictor-zoo-us-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票</th>
              <th scope="col" className="num">2015 年起年化</th>
              <th scope="col" className="num">2015 年起回撤</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddTrough?.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.avgEquity.toFixed(0)}%</td>
                <td className="num">{pct(r.s.since2015.cagr)}</td>
                <td className="num">{pct(r.s.since2015.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <GateTable g={G1} title={`C1 防守型：${G1.verdict}`} testId="lab-predictor-zoo-us-gates-c1" />
      <GateTable g={G2} title={`C2 进攻型：${G2.verdict}`} testId="lab-predictor-zoo-us-gates-c2" />
      <ul className="ss-list">
        <li>
          <strong>卡在 1987 年</strong>：现行最深的回撤是 1987 年 10 月单月暴跌（8 月到 11 月，持有大盘 {pct(c87.H)}）。那几个月均线信号全在上方、组合偏高，C2 多持了一档，这段亏 {pct(c87.C2)}，现行 {pct(c87.B)}。
          月度预测对单月崩盘无能为力。
        </li>
        <li>
          <strong>时点有一点信息，但不够</strong>：把 C2 的升档月份随机平移 {data.placebo.shifts} 次，实际排在前 4%（校正后 p {data.placebo.C2.toFixed(3)}）；C1 的防守主要在 1973–74、2000–02 这类慢熊，校正后 p {data.placebo.C1.toFixed(3)}，差一点。
        </li>
        <li>
          <strong>2015 年以来的「多赚」是多持股票</strong>：C2 这十年年化 {pct(C2.since2015.cagr)}、平均股票 {C2.since2015.avgEquity.toFixed(0)}%；一直持有 {CONST_C2.avgEquity.toFixed(0)}% 股票就有 {pct(CONST_C2.since2015.cagr)}。同期组合预测并不比历史平均准。
        </li>
      </ul>

      <h4 className="ss-h3">危机段（持有大盘跌 15% 以上，段内收益）</h4>
      <TableWrap label="危机段">
        <table className="cs-table" data-testid="lab-predictor-zoo-us-crisis">
          <thead>
            <tr>
              <th scope="col">高点 → 谷底</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1 降一档</th>
              <th scope="col" className="num">C2 升一档</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.trough}>
                <th scope="row">{c.peak ?? '1973-02 起'} → {c.trough}</th>
                <td className="num">{pct(c.H)}</td>
                <td className="num">{pct(c.B)}</td>
                <td className="num">{pct(c.C1)}</td>
                <td className="num">{pct(c.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-predictor-zoo-us-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">对现行（百分点）</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">2015 年起对现行</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.id}>
                <th scope="row">{e.id} {e.label}</th>
                <td className="num">{pct(e.cagr)}</td>
                <td className="num">{pct(e.mdd)}</td>
                <td className="num">{e.sharpe.toFixed(2)}</td>
                <td className="num">{pts(e.dB)}</td>
                <td className="num">{pts(e.dMdd)}</td>
                <td className="num">{pts(e.r6dB)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-predictor-zoo-us-x2"><strong>「预期为负就降一档」一次都没触发</strong>（X2，与现行完全相同，年化差 {pts(x2.dB)}）：组合预测总在历史平均附近，1973 年以来从没低于 0，所以确认候选改成「低于历史平均」。</li>
        <li><strong>中位数代替平均（X5b）</strong>年化 {pts(x5b.dB)}、回撤只深 {Math.abs(x5b.dMdd).toFixed(2)}，数字上过线；但它和 C2 的差别几乎只在 1987 年 10 月一个月的读数正负（差 0.001 个百分点），是看了结果才能挑的自由度，不能升级。</li>
        <li>只用宏观变量降一档（X6a）回撤浅 {pts(x6a.dMdd)}，但年化少 {Math.abs(x6a.dB).toFixed(2)}；均值-方差择时（X8）回撤 {pct(x8.mdd)}，权重变化主要来自波动估计而不是预测。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改</strong>。两个确认候选都不通过；探索格子只是线索。</li>
        <li><strong>「合起来更稳」在 2015 年以后也不成立</strong>，与 2024 年论文更新的结论一致：几十个变量发表后大多失效。</li>
        <li><strong>口径</strong>：月末收益，看不到月内回撤；预测目标是标普 500 含息对数超额收益，组合用 Ken French 大盘；均线 / 动量只做了 8 个（数据里没有成交量）。美国 1973–2026 的收益反复用过，即使通过也只能判「历史未证伪」。</li>
        <li>当前读数（对 {data.latest.month} 的月度预测）比历史平均高 {pts(data.latest.dBp)} 个百分点，只作记录，不进任何规则。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/predictor-zoo-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算变量、回归与组合，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：Amit Goyal 个人主页（Goyal &amp; Welch 2008 更新版月度数据）；Kenneth R. French Data Library。
      </p>
    </article>
  )
}
