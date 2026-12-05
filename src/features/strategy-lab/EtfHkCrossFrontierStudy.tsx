import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/etf-hk-cross-frontier.json'

/** L-136 前沿复查：A 股 ETF 规则、港股与跨市场配置族；确认候选「人民币五类资产各自趋势过滤」。
 *  数字来自 docs/research/etf-hk-cross-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const { C1, B, K, H } = data.main
const r15 = data.recent[0]

const MAIN_ROWS = [
  { key: 'C1', label: '五类各自看趋势（月末高于 10 个月均线才持有，否则这 20% 放现金）', s: C1 },
  { key: 'B', label: '对照：五类一直各 20%，每月调回', s: B },
  { key: 'K', label: `同平均仓位：五类各 ${(C1.exposure / 5).toFixed(1)}%、其余现金，一直不动`, s: K },
  { key: 'H', label: '只持有沪深 300（全收益）', s: H },
]

export default function EtfHkCrossFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-etf-hk-cross-frontier" aria-labelledby="lab-etf-hk-cross-frontier-title" data-testid="lab-etf-hk-cross-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 按门槛读数「{data.gradeByGates}」· {data.finalLabel} · 不改任何影子运行与前推记录
      </p>
      <h3 id="lab-etf-hk-cross-frontier-title">A 股、港股、美股、黄金、国债各放两成，各自跌破均线就换现金：前沿文献复查</h3>

      <div className="ss-cover lab-answer" data-testid="lab-etf-hk-cross-frontier-answer">
        <p className="ss-cover__summary">
          <strong>有比对照更好的写法，属于防守型，但好处主要来自 2008 年，2016 年以后和「少拿点股票」差不多。</strong>
          {data.window[0]} 至 {data.window[1]}，五类各自看趋势年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}；五类一直等权 {pct(B.cagr)} / {pct(B.mdd)}；只持沪深 300 {pct(H.cagr)} / {pct(H.mdd)}。
          事先写定的九条门槛全部通过（按门槛读数「{data.gradeByGates}」）。但 2015 年起它年化 {pct(r15.C1.cagr)}、回撤 {pct(r15.C1.mdd)}，
          和同平均仓位一直不动（{pct(r15.K.cagr)} / {pct(r15.K.mdd)}）几乎一样，择时本身近年没有多出东西。
          本月跨市场的检验名额已被另一项研究用完，按规则这次结果只能当探索看，是否计入由站长决定。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：这一族九项研究（朋友 ETF 规则、创业板换装、动量轮动、港股择时、卖空、A/H 轮动、A 股美股倾斜）都没通过，原因有两条：单一市场择时的「少跌」基本等于「少拿股票」；在几只高度相关的股票之间挑来挑去，对池子和单一年份太敏感。
        文献里针对这两点的经典做法是「每类资产各自看自己的趋势、等权分散」（Faber 2007；Clare 等 2016；Hurst 等 2017）：某一类破位只动 20%，不排名、不挑池子。
        <strong>怎么测</strong>：人民币计、含股息，每类扣真实可买基金的年费（0.2%–1.0%），每次调仓扣 0.15%；月末收盘出信号、当天调仓。预注册在算任何收益之前单独提交。
      </p>

      <h4 className="ss-h3">确认候选与对照</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-etf-hk-cross-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window[0]} 至 {data.window[1]}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.exposure.toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：2008 年五类等权全年 {pct(data.yearly2008.B)}，各自看趋势只 {pct(data.yearly2008.C1)}（美股 2007 年 11 月末、A 股和港股 2008 年 1 月末离场，黄金 2008 年 6 月末离场，下半年只剩国债和现金）。
        平均在场比例：A 股 {data.inMarket.A}%、港股 {data.inMarket.HK}%、美股 {data.inMarket.US}%、黄金 {data.inMarket.AU}%、国债 {data.inMarket.BD}%。
      </p>

      <h4 className="ss-h3">逐条门槛（防守型）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-etf-hk-cross-frontier-gates">
          <thead>
            <tr><th scope="col">门槛</th><th scope="col">结果</th></tr>
          </thead>
          <tbody>
            {data.gates.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.label}</th>
                <td>{`${g.pass ? '过' : '不过'}：${g.text}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">近期分段</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-etf-hk-cross-frontier-recent">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">各自看趋势</th>
              <th scope="col" className="num">五类等权</th>
              <th scope="col" className="num">同平均仓位</th>
              <th scope="col" className="num">沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.C1.cagr)} / {pct(r.C1.mdd)}</td>
                <td className="num">{pct(r.B.cagr)} / {pct(r.B.mdd)}</td>
                <td className="num">{pct(r.K.cagr)} / {pct(r.K.mdd)}</td>
                <td className="num">{pct(r.H.cagr)} / {pct(r.H.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">每格是「年化 / 最大回撤」。2015 年起回撤只浅约 4 个百分点、年化少约 1 个百分点，过了「近期仍有效」的宽松写法，但和同平均仓位一直不动打平。</p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <ul className="ss-list" data-testid="lab-etf-hk-cross-frontier-frontier">
        {data.frontier.map(f => (
          <li key={f.id}><strong>{f.title}</strong>{f.tested ? '' : '（本轮不测）'}：{f.line}</li>
        ))}
      </ul>
      <p className="ss-p">
        开源项目（GitHub 上的 A 股 ETF 轮动框架、券商研报复现）多数在一两年的短样本上挑最好的写法，池子是今天还活着的 ETF；其中「每只 ETF 各自过均线」正是本研究的写法，但它们没有对同平均仓位做对照。
      </p>

      <h4 className="ss-h3">探索：{data.explore.length} 格（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-etf-hk-cross-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">时段</th>
              <th scope="col" className="num">年化 / 回撤</th>
              <th scope="col">对照</th>
              <th scope="col" className="num">对照年化 / 回撤</th>
              <th scope="col" className="num">2015 年起年化（写法 / 对照）</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.label}>
                <th scope="row">{x.label}</th>
                <td>{x.window}</td>
                <td className="num">{pct(x.cand.cagr)} / {pct(x.cand.mdd)}</td>
                <td>{x.refLabel}</td>
                <td className="num">{pct(x.ref.cagr)} / {pct(x.ref.mdd)}</td>
                <td className="num">{pct(x.recent.cand)} / {pct(x.recent.ref)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-etf-hk-cross-frontier-x9">
          <strong>朋友规则（冷却期内，只描述）</strong>：平均持仓 {data.friendDsr.avgPosition}%，比同平均仓位一直不动多赚，但把这一族做过的 10 次 / 30 次试验折进去后，
          「夏普真的更高」的概率只剩 {(data.friendDsr.dsr10 * 100).toFixed(0)}% / {(data.friendDsr.dsr30 * 100).toFixed(0)}%（不折时 {(data.friendDsr.psr * 100).toFixed(0)}%）。
          {data.friendRecent.map(f => `${f.label} ${pct(f.rule)} 对 ${pct(f.K)}`).join('，')}。
        </li>
        <li>最有意思的一格：朋友规则空仓时改持国债（X9b），收益比只持沪深 300 略高、回撤浅一大半，2015 年起也更好；但这是看过结果的探索，规则又在冷却期，不能采用。</li>
        <li>美股领先港股（X7）没有帮上忙：1997 年亚洲金融危机时美股在均线上方，港股照跌。创业板换装（X5）、L-092 原池过滤（X6）都不比不过滤好。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则、影子运行与前推记录</strong>。即使按门槛读数通过，也只是「历史未证伪」：五个资产的历史都被本站其他研究看过；而且本月跨市场名额已满，按规则只按探索处理。</li>
        <li><strong>好处集中在 2008 年</strong>：去掉 2007-10 至 2008-10 那段后，回撤只浅约 4 个百分点；2016 年以后年化落后等权约 1.3 个百分点。</li>
        <li><strong>国债占便宜</strong>：2005–2026 年是利率下行期，国债几乎一直在场且回报稳定（Clare 等 2016 也自承这一偏差）。利率上行期的表现没有样本。</li>
        <li><strong>口径</strong>：月末收盘，看不到月内回撤；美股、港股收盘晚于北京，信号晚一个月也基本不变（门槛 R2）；港股股息按盈富基金实际分红；未计 QDII 场内溢价。</li>
      </ul>
      <p className="ss-p">
        文献、逐项前沿检索、诊断、预注册与明细见 docs/research/etf-hk-cross-frontier-2026-12-06/（LITERATURE、FRONTIER、IDEAS、SPEC、RESULTS、CLARIFY-1、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数、Yahoo Finance、东方财富、上海黄金交易所、香港金融管理局、FRED。
      </p>
    </article>
  )
}
