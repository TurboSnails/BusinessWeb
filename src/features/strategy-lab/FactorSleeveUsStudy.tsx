import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/factor-sleeve-us.json'

/** L-081 综合策略的股票部分换成只做多的大市值因子组合。数字来自 docs/research/factor-sleeve-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const y2009 = data.crash.find(r => r.key === 'y2009')!
const mm2009 = data.crash.find(r => r.key === 'mar_may2009')!
const etfRow = (key: string) => data.etf.rows.find(r => r.key === key)!
const x3 = data.explore.find(r => r.id === 'X3')!
const x5 = data.explore.find(r => r.id === 'X5')!
const x7 = data.explore.find(r => r.id === 'X7')!

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 股票部分全放大盘动量股', s: C1 },
  { key: 'C2', label: 'C2 一半动量股 + 一半高盈利股', s: C2 },
  { key: 'B', label: '现行综合策略（股票部分全买大盘，不借钱）', s: B },
  { key: 'H', label: '一直持有标普（大盘含息）', s: H },
]
const ETF_LABEL: Record<string, string> = {
  B_etf: '现行档位 × SPY', C1_etf: '现行档位 × MTUM', C2_etf: '现行档位 × 一半 MTUM + 一半 QUAL',
  hold_SPY: '一直持有 SPY', hold_MTUM: '一直持有 MTUM', hold_QUAL: '一直持有 QUAL',
}

export default function FactorSleeveUsStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-factor-sleeve-us" aria-labelledby="lab-factor-sleeve-us-title" data-testid="lab-factor-sleeve-us">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 进攻型 · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-factor-sleeve-us-title">综合策略的股票部分换成「动量股 / 高盈利股」：能不能明显多赚？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-factor-sleeve-us-answer">
        <p className="ss-cover__summary">
          <strong>多赚了一点，但不够「明显」，两个写法都不通过。</strong>现行档位和现金不变，只把股票部分从大盘换成只做多、能用 ETF 买到的因子组合。
          {data.window.start} 至 {data.window.end}，全放动量股年化 {pct(C1.cagr)}，一半动量一半高盈利 {pct(C2.cagr)}，现行 {pct(B.cagr)}；
          最大回撤 {pct(C1.mdd)} / {pct(C2.mdd)} 对 {pct(B.mdd)}，几乎一样。事先要求至少多 1 个百分点，实际只多 {pts(C1.cagr - B.cagr)} / {pts(C2.cagr - B.cagr)}。
          而且好处越往后越小：2010 年起动量版 {pct(C1.post2010)}，反而低于现行 {pct(B.post2010)}；成本翻倍后动量版的优势完全消失。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：先读文献——个股动量（Jegadeesh & Titman 1993）和盈利能力（Novy-Marx 2013、Fama-French 2015）是证据最扎实、在大盘股里也成立的两种「只做多也能拿到」的溢价；
        主要风险是动量崩溃（2009 年 3–5 月，Daniel & Moskowitz 2016）和发表后衰减（McLean & Pontiff 2016：平均少一半多）。
        数据用 Ken French 数据库的大市值组合：动量取「大盘股里过去一年涨得最多的三成」，盈利取「大盘股里经营利润率最高的三成」，都按市值加权，并扣掉估计的交易成本（动量每年 1%、盈利每年 0.35%）。
        低波、价值、回购类组合留给别的研究的锁箱，没有用；主窗口截至 2023 年 10 月。两个写法都在算之前提交了预注册，选的都是「进攻型」门槛：年化至少多 1 个百分点、回撤不深超过 3 个百分点、夏普不低于现行。
      </p>

      <h4 className="ss-h3">主要数字</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2000 年起年化</th>
              <th scope="col" className="num">2010 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddTrough.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.s.post2000)}</td>
                <td className="num">{pct(r.s.post2010)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 动量</th>
              <th scope="col">C2 动量 + 盈利</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('C1', id)
              const b = gateRow('C2', id)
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
        读法：多出来的那一点不像运气（按月重抽 1 万次：如果因子其实没有增量，看到这么大差距的机会 C2 约 4%、C1 约 9%），选对方向也确实重要——反过来买「动量输家 + 低盈利」每年少 {Math.abs(x7.dB).toFixed(2)} 个百分点。
        问题是放进现行策略后，股票平均只占约三分之二，因子本身每年多出的 1 个多百分点被摊薄到 0.6 左右；而且大部分出现在 1998 年以前。
      </p>

      <h4 className="ss-h3">分段：越往后越小</h4>
      <TableWrap label="分段年化与回撤">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-segments">
          <thead>
            <tr>
              <th scope="col">窗口（至 2023-10）</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">持有标普</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.key}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct(s.C1.cagr)} / {pct(s.C1.mdd)}</td>
                <td className="num">{pct(s.C2.cagr)} / {pct(s.C2.mdd)}</td>
                <td className="num">{pct(s.B.cagr)} / {pct(s.B.mdd)}</td>
                <td className="num">{pct(s.H.cagr)} / {pct(s.H.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">每格是「年化 / 最大回撤」。高盈利那一半让 C2 每段的回撤都比现行浅，但年化增量在 2000 年后基本只剩零点一个百分点。</p>

      <h4 className="ss-h3">动量崩溃：2009 年</h4>
      <TableWrap label="2009 年累计收益">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-crash">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">动量股本身</th>
              <th scope="col" className="num">高盈利股本身</th>
              <th scope="col" className="num">大盘</th>
            </tr>
          </thead>
          <tbody>
            {data.crash.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct1(r.C1)}</td>
                <td className="num">{pct1(r.C2)}</td>
                <td className="num">{pct1(r.B)}</td>
                <td className="num">{pct1(r.legMOM)}</td>
                <td className="num">{pct1(r.legPROF)}</td>
                <td className="num">{pct1(r.legMKT)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-factor-sleeve-us-crash-note">
        2009 年 3–5 月大盘反弹 {pct1(mm2009.legMKT)}，动量股只涨 {pct1(mm2009.legMOM)}：之前跌得最惨的股票反弹最猛，过去的赢家被甩下。
        现行策略那半年只有三成股票，所以全年 C1 只比现行少 {(y2009.B - y2009.C1).toFixed(1)} 个百分点；但这也说明，谷底之后最该赚钱的那几个月，动量是拖累。
      </p>

      <h4 className="ss-h3">能买到的 ETF 实际表现（上市后，只作参考）</h4>
      <TableWrap label="ETF 对照">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-etf">
          <thead>
            <tr>
              <th scope="col">{data.etf.window[0]} 至 {data.etf.window[1]}</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.rows.map(r => (
              <tr key={r.key}>
                <th scope="row">{ETF_LABEL[r.key]}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-factor-sleeve-us-etf-note">
          换成 MTUM 的 ETF 版年化 {pct(etfRow('C1_etf').cagr)}，比 SPY 版 {pct(etfRow('B_etf').cagr)} 高，但几乎全部来自最近三年：
          {data.etf.overlap.window[0]} 至 {data.etf.overlap.window[1]} 两者是 {pct(data.etf.overlap.C1_etf)} 对 {pct(data.etf.overlap.B_etf)}；
          {data.etf.after2023.window[0]} 以后 MTUM 年化 {pct(data.etf.after2023.hold_MTUM)}，SPY {pct(data.etf.after2023.hold_SPY)}。这三年动量特别强，不能外推。
        </li>
        <li>
          ETF 和研究用的组合不完全一样：MTUM 半年调仓、按风险调整打分，与研究里的动量组合走势相关 {data.etf.overlap.momVsMtum.corr.toFixed(2)}，但每年差 {pts(data.etf.overlap.momVsMtum.dCagr)} 个百分点；
          QUAL 看 ROE、负债和盈利稳定，与高盈利组合相关 {data.etf.overlap.profVsQual.corr.toFixed(2)}，每年差 {pts(data.etf.overlap.profVsQual.dCagr)}。
        </li>
      </ul>

      <h4 className="ss-h3">探索：7 种别的写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-factor-sleeve-us-explore">
          <thead>
            <tr>
              <th scope="col">股票部分</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">对现行（百分点）</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">2010 年起对现行</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pts(r.dB)}</td>
                <td className="num">{pts(r.dMdd)}</td>
                <td className="num">{pts(r.post2010dB)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-factor-sleeve-us-x3">最接近门槛的是「全放保守投资的公司」（X3）：{pct(x3.cagr)}，多 {pts(x3.dB)} 个百分点、回撤还浅一点；但它是 7 格里事后挑出的最好一格，2010 年后只多 {pts(x3.post2010dB)}，也没有对应的大盘 ETF。</li>
        <li>「过去两年大盘下跌就改回大盘」的动量崩溃开关（X5）反而更差：回撤深 {Math.abs(x5.dMdd).toFixed(2)} 个百分点、2010 年后少 {Math.abs(x5.post2010dB).toFixed(2)}，与之前在板块上的结论一致。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，股票部分继续全买大盘</strong>，不建前推记录。</li>
        <li><strong>历史数据都看过</strong>：美国 1973–2026 和这些大盘风格组合之前都用过，即使通过也只能判「历史未证伪」。</li>
        <li><strong>成本是估计的</strong>：研究组合每月调仓、不含成本，这里按动量每年 1%、盈利每年 0.35% 扣；成本翻倍时动量版的优势归零。</li>
        <li><strong>月末口径</strong>看不到月内回撤；全部写法的最大回撤都出在 1987 年股灾，换股票种类改变不了这一点。</li>
      </ul>
      <p className="ss-p">
        文献、诊断、预注册、逐条门槛与探索明细见 docs/research/factor-sleeve-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationN} 个数字，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：Kenneth R. French Data Library；Yahoo Finance（MTUM、QUAL、SPY）。
      </p>
    </article>
  )
}
