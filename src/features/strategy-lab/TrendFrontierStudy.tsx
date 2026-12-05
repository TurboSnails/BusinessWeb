import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/trend-frontier.json'

/** L-131 趋势防下跌族前沿复查。数字来自 docs/research/trend-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
type Stat = { cagr: number; mdd: number; sharpe: number }
const trio = (s: Stat): string => `${pct(s.cagr)} / ${pct(s.mdd)} / ${s.sharpe.toFixed(2)}`
const [C1, C2] = data.candidates
const GATE_IDS = C1.gates.map(g => g.id)
const x3 = data.cryptoExplore.find(r => r.id === 'X3')!
const cH = data.cryptoExplore.find(r => r.id === 'H')!
const tr = data.tranche

export default function TrendFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-trend-frontier" aria-labelledby="lab-trend-frontier-title" data-testid="lab-trend-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {C1.verdict}、C2 {C2.verdict} · 规则不变
      </p>
      <h3 id="lab-trend-frontier-title">趋势防下跌族前沿复查：「快慢信号打架时信谁」能不能改进趋势择时</h3>

      <div className="ss-cover lab-answer" data-testid="lab-trend-frontier-answer">
        <p className="ss-cover__summary">
          <strong>没有找到比现有写法更好的。</strong>这一轮把趋势页签里 8 项研究逐项对照了近年的论文和开源项目，最有文献支撑的新写法是 2023 年《金融经济学杂志》的「动量转折点」：
          看过去 12 个月和上个月两个信号，两者打架时按历史决定信谁。事先选它在比特币和以太坊上做确认、按防守型判：比特币年化 {pct(C1.cand.cagr)}（持有 {pct(C1.hold.cagr)}），
          最大回撤 {pct(C1.cand.mdd)}（持有 {pct(C1.hold.mdd)}），只浅 {C1.mddDiff.toFixed(2)} 个百分点；以太坊回撤只浅 {C2.mddDiff.toFixed(2)} 个百分点，
          都没达到要求的 10 个百分点，信号晚一个月就大幅变差，两个都「{C1.verdict}」。美股、14 国和 1871–1934 年的探索里，它也没胜过本站已有的十个月均线。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：12 个月平均月收益为正、上月也涨叫「牛」（满仓），都跌叫「熊」（空仓）；12 个月涨、上月跌叫「修正」，12 个月跌、上月涨叫「反弹」，
        这两种情况的仓位用当时以前的历史按论文公式估计。比特币估出来是「修正时不减仓、反弹时满仓」，等于只在熊状态空仓——12 个月的慢信号在加密的顶部反应太慢。
        成本单边 0.10%，现金不计息；预注册在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与持有对比">
        <table className="cs-table" data-testid="lab-trend-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">区间</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2023 年起年化 / 回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.candidates.flatMap(c => [
              <tr key={c.id}>
                <th scope="row">{c.label}</th>
                <td>{c.start} 至 {c.end}</td>
                <td className="num">{pct(c.cand.cagr)}</td>
                <td className="num">{pct(c.cand.mdd)}</td>
                <td className="num">{c.cand.sharpe.toFixed(2)}</td>
                <td className="num">{pct(c.recent['2023'].cand.cagr)} / {pct(c.recent['2023'].cand.mdd)}</td>
              </tr>,
              <tr key={`${c.id}-H`}>
                <th scope="row">持有 {c.asset}</th>
                <td>同上</td>
                <td className="num">{pct(c.hold.cagr)}</td>
                <td className="num">{pct(c.hold.mdd)}</td>
                <td className="num">{c.hold.sharpe.toFixed(2)}</td>
                <td className="num">{pct(c.recent['2023'].hold.cagr)} / {pct(c.recent['2023'].hold.mdd)}</td>
              </tr>,
            ])}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-trend-frontier-gates">
          <thead>
            <tr>
              <th scope="col">门槛（单一市场防守型）</th>
              <th scope="col">C1 比特币</th>
              <th scope="col">C2 以太坊</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = C1.gates.find(g => g.id === id)!
              const b = C2.gates.find(g => g.id === id)!
              return (
                <tr key={id}>
                  <th scope="row">{a.label}</th>
                  <td>{a.pass ? '过' : '不过'}：{a.text}</td>
                  <td>{b.pass ? '过' : '不过'}：{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：它在加密上其实更像「进攻」——比同样平均仓位的恒定持有多赚 {pts(C1.constDiff)}（比特币）和 {pts(C2.constDiff)}（以太坊）个百分点，
        但事先写的是防守型，不改判。以太坊对价格来源很敏感：换成 Binance 收盘价（{data.ethBinance.from} 起）同一规则 {pct(data.ethBinance.cand.cagr)}，持有 {pct(data.ethBinance.hold.cagr)}。
      </p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <TableWrap label="逐项前沿检索">
        <table className="cs-table" data-testid="lab-trend-frontier-frontier">
          <thead>
            <tr>
              <th scope="col">研究</th>
              <th scope="col">来源</th>
              <th scope="col">改进思路</th>
              <th scope="col">本轮结果</th>
            </tr>
          </thead>
          <tbody>
            {data.frontier.map(f => (
              <tr key={f.id}>
                <th scope="row">{f.title}</th>
                <td>{f.source}</td>
                <td>{f.idea}</td>
                <td>{f.tested}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索（只作参考，不能据此采用）</h4>
      <TableWrap label="加密探索">
        <table className="cs-table" data-testid="lab-trend-frontier-crypto">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">比特币 年化 / 回撤 / 夏普</th>
              <th scope="col" className="num">以太坊 年化 / 回撤 / 夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.cryptoExplore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id === 'H' ? '' : `${r.id} `}{r.label}</th>
                <td className="num">{trio(r.btc)}</td>
                <td className="num">{trio(r.eth)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <TableWrap label="美股与其他探索">
        <table className="cs-table" data-testid="lab-trend-frontier-other">
          <thead>
            <tr>
              <th scope="col">写法（对应研究）</th>
              <th scope="col" className="num">年化 / 回撤 / 夏普</th>
              <th scope="col" className="num">对照</th>
              <th scope="col">读法</th>
            </tr>
          </thead>
          <tbody>
            {data.otherExplore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}（{r.study}）</th>
                <td className="num">{trio(r.cand)}</td>
                <td className="num">{r.baseLabel} {trio(r.base)}</td>
                <td>{r.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-trend-frontier-x3">
          <strong>最有意思的一格</strong>：多周期合成（X3，5 条不同长度的均线里站上几条就持几成）在两个币上都年化更高、回撤更浅（比特币 {pct(x3.btc.mdd)} 对持有 {pct(cH.btc.mdd)}）。
          但它是看过旧研究之后想到的、每天微调仓位，且 2023 年起比特币年化低于持有；要用须另写预注册、最好用以后的新数据。
        </li>
        <li data-testid="lab-trend-frontier-tranche">
          <strong>调仓日的运气比「按周还是按月」大得多</strong>：同一条十个月均线规则，只因每月调仓的日子不同，1974–2026 年年化从 {pct(tr.cagrMin)} 到 {pct(tr.cagrMax)}；
          分成 4 份在不同日子调仓，年化 {pct(tr.t4.cagr)}、回撤 {pct(tr.t4.mdd)}，落在中间——分批消掉运气，不创造收益。
        </li>
        <li>
          14 国：动态写法 14 国都少跌（回撤中位浅 {data.countries.dyn.medMddDiff.toFixed(1)} 个百分点），年化中位 {pts(data.countries.dyn.medCagrDiff)}；跨国统一参数版年化中位 {pts(data.countries.common.medCagrDiff)}、{data.countries.common.higherCagr}/14 国更高，
          是唯一略胜十个月均线（{pts(data.countries.ma10.medCagrDiff)}）的一格。
        </li>
        <li>
          月中刹车为什么难：1973 年以来「修正」状态（12 个月仍涨、上月跌）之后的年化超额 {data.states['1973-2026'].Co.toFixed(1)}%，不比「牛」（{data.states['1973-2026'].Bu.toFixed(1)}%）差。
        </li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>规则不变</strong>：综合策略、十个月均线、BTC 观察都不改。</li>
        <li>美股与跨市场 2026 年 12 月的确认名额已用完、相关方法在冷却期，所以美国、14 国、1871 年的格子只作描述；加密数据也不是第一次用，即使通过也只能「历史未证伪」。</li>
        <li>论文原文是多空、按月；这里改成满仓 / 空仓之间的长仓版，现金不计息。加密样本短（比特币约 14 年），熊状态只有二十来个月。</li>
      </ul>
      <p className="ss-p">
        预注册、逐项检索和明细见 docs/research/trend-frontier-2026-12-06/（FRONTIER、LITERATURE、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationCompared} 个数字，最大差 {data.replicationMaxDiff.toExponential(1)}。
        数据：Bitstamp、Coin Metrics、Binance；Robert Shiller 标普月度数据；FRED；NBER Macrohistory；L-031 的 14 国数据。历史统计，不构成投资建议。
      </p>
    </article>
  )
}
