import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/rotation-frontier.json'

/** L-134 轮动族前沿复查。数字来自 docs/research/rotation-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

type Trio = { cagr: number; mdd: number; sharpe: number }

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const trio = (s: Trio | null): string => (s ? `${pct(s.cagr)} / ${pct(s.mdd)} / ${s.sharpe.toFixed(2)}` : '—')
const row = (key: string) => data.main.find(r => r.key === key)!
const C1 = row('C1')
const C2 = row('C2')
const S1 = row('S1')
const K2 = row('K2')
const H = row('H')
const e2015 = data.etf.find(e => e.seg === '2015')!
const x6 = data.explore.find(x => x.id === 'X6')!
const GATE_GROUPS = [
  { key: 'C1' as const, title: 'C1 残差板块动量（进攻型）' },
  { key: 'C2' as const, title: 'C2 波动管理板块动量（防守型）' },
]

export default function RotationFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-rotation-frontier" aria-labelledby="lab-rotation-frontier-title" data-testid="lab-rotation-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改板块轮动、不改综合策略
      </p>
      <h3 id="lab-rotation-frontier-title">轮动族前沿复查：板块轮动能不能用新论文的办法改得更好？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-rotation-frontier-answer">
        <p className="ss-cover__summary">
          <strong>两条新改法都不能代替现在的纯动量 S1。</strong>
          C1 按「去掉大盘影响后的板块自身强弱」排序：1929–2023 年年化 {pct(C1.cagr)}，比大盘 {pct(H.cagr)} 多，但不如 S1 的 {pct(S1.cagr)}，成本翻倍后多赚的不到 2 个百分点，判「{data.verdict.C1}」。
          它在 ETF 时代反而最好：2015 年起 {pct(e2015.C1.cagr)}，S1 {pct(e2015.S1.cagr)}、SPY {pct(e2015.H.cagr)}，值得以后对照观察。
          C2 波动高时减仓：最大回撤从 S1 的 {pct(S1.mdd)} 降到 {pct(C2.mdd)}，但年化 {pct(C2.cagr)} 没胜过「一直持 {data.wbar}% 仓位」的 {pct(K2.cagr)}，
          2015 年起也比 SPY 少 {(e2015.H.cagr - e2015.C2.cagr).toFixed(2)} 个百分点，判「{data.verdict.C2}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：逐项检索了轮动页签 7 项研究相关的论文和开源实现，挑出两条最有顶刊支撑、本站没测过的改法做事先登记的确认检验（每月持 3 个板块不变）：
        C1 用 Blitz 等（2011）的残差动量；C2 用 Barroso 与 Santa-Clara（2015）、Grobys 等（2018，行业版）的按波动管理风险——本站不借钱，只能把仓位封顶 100%、多余放现金，所以算防守型。
        其余 11 种只作探索。数据是 Ken French 11 个板块 1929-07 至 2023-10 与 9 只板块 ETF 2002–2026。
      </p>

      <h4 className="ss-h3">主要数字（1929-07 至 2023-10）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-rotation-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.main.map(r => (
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

      <h4 className="ss-h3">最近是否有效（9 只板块 ETF，年化 / 最大回撤 / 夏普）</h4>
      <TableWrap label="ETF 分段">
        <table className="cs-table" data-testid="lab-rotation-frontier-etf">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col">C1 残差</th>
              <th scope="col">C2 波动管理</th>
              <th scope="col">S1 纯动量</th>
              <th scope="col">9 只等权</th>
              <th scope="col">SPY</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.map(e => (
              <tr key={e.seg}>
                <th scope="row">{e.label}</th>
                <td>{trio(e.C1)}</td>
                <td>{trio(e.C2)}</td>
                <td>{trio(e.S1)}</td>
                <td>{trio(e.EW)}</td>
                <td>{trio(e.H)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">几次大跌里的累计收益</h4>
      <TableWrap label="危机段">
        <table className="cs-table" data-testid="lab-rotation-frontier-crisis">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">大盘</th>
              <th scope="col" className="num">S1</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.name}>
                <th scope="row">{c.name}</th>
                <td className="num">{pct(c.H)}</td>
                <td className="num">{pct(c.S1)}</td>
                <td className="num">{pct(c.C1)}</td>
                <td className="num">{pct(c.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">读法：C2 在慢慢跌的熊市（1929–32、1937、2008）里少亏很多，在 2020 年这种一个月内的急跌里来不及减仓。</p>

      <h4 className="ss-h3">逐条门槛</h4>
      {GATE_GROUPS.map(gr => (
        <TableWrap key={gr.key} label={`${gr.title}门槛`}>
          <table className="cs-table" data-testid={`lab-rotation-frontier-gates-${gr.key}`}>
            <caption>{gr.title}：{data.gates[gr.key].verdict}</caption>
            <thead>
              <tr>
                <th scope="col">门槛</th>
                <th scope="col">结果</th>
              </tr>
            </thead>
            <tbody>
              {data.gates[gr.key].rows.map(g => (
                <tr key={g.id}>
                  <th scope="row">{g.id} {g.label}</th>
                  <td>{g.pass ? '过' : '不过'}：{g.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}

      <h4 className="ss-h3">前沿文献与开源项目怎么说</h4>
      <ul className="ss-list" data-testid="lab-rotation-frontier-literature">
        {data.frontier.map(f => (
          <li key={f.id}>
            <strong>{f.title}</strong>{f.tested ? '' : '（本轮不测）'}：{f.text}
          </li>
        ))}
      </ul>

      <h4 className="ss-h3">探索：11 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-rotation-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">对应研究</th>
              <th scope="col">全段</th>
              <th scope="col">2015 年起</th>
              <th scope="col">读法</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.id}>
                <th scope="row">{x.id} {x.label}</th>
                <td>{x.study}</td>
                <td>{trio(x.main)}</td>
                <td>{trio(x.recent)}</td>
                <td>{x.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-rotation-frontier-x6">
        <strong>最有意思的一格</strong>：只在「过去两年大盘为负」时才按波动减仓（X6），1929–2023 年 {trio(x6.main)}，年化和 S1 几乎一样、回撤浅约 14 个百分点；
        但这个状态定义来自已经证伪的研究，是看过数据后挑的，只能当线索。
      </p>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>板块轮动 S1 不改，综合策略不改。</strong>C1 可以在 S1 的影子记录旁边当对照；C2 的好处是「同样仓位少亏」，不是多赚，不符合事先写定的门槛。</li>
        <li><strong>都不是样本外。</strong>这些行业和 ETF 数据之前的研究都看过，最高只能判「历史未证伪」。</li>
        <li><strong>C1 换手更高</strong>（每年约 {data.turnover.C1} 倍对 S1 {data.turnover.S1} 倍），成本一高近期优势就没了；境内买美股板块 ETF 的真实成本远高于回测假设。</li>
        <li><strong>月末口径</strong>，看不到月内回撤。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐项检索与明细见 docs/research/rotation-frontier-2026-12-06/（LITERATURE、FRONTIER、IDEAS、SPEC、RESULTS、INTEGRATION）。
        第二实现独立重算 {data.replication.n} 个数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。数据：Kenneth R. French Data Library；Yahoo Finance；FRED。
      </p>
    </article>
  )
}
