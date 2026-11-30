import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/option-income-us.json'

/** L-091 卖期权收入策略（CBOE PutWrite）当股票部分。数字来自 docs/research/option-income-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H, K1, K2 } = data.main
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const seg = (key: string) => data.segments.find(s => s.key === key)!
const crisis = (key: string) => data.crises.find(c => c.key === key)!
const rate = (key: string) => data.rates.find(r => r.key === key)!
const x = (id: string) => data.explore.find(r => r.id === id)!

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 综合策略，股票部分全换成卖看跌（PUT）', s: C1 },
  { key: 'B', label: '现行综合策略（股票部分全买大盘，不借钱）', s: B },
  { key: 'K1', label: `现行档位再等比降到 ${(data.k1 * 100).toFixed(0)}%（与 C1 同波动）`, s: K1 },
  { key: 'C2', label: 'C2 一直持有卖看跌（PUT）', s: C2 },
  { key: 'H', label: '一直持有标普（大盘含息）', s: H },
  { key: 'K2', label: `一直持有 ${(data.k2 * 100).toFixed(0)}% 大盘 + 现金（与 C2 同波动）`, s: K2 },
]

export default function OptionIncomeUsStudy(): JSX.Element {
  const h1 = seg('h1')
  const h2 = seg('h2')
  const s2015 = seg('2015')
  const c2020 = crisis('2020')
  const c2008 = crisis('2008')
  return (
    <article className="ss-section lab-study" id="lab-option-income-us" aria-labelledby="lab-option-income-us-title" data-testid="lab-option-income-us">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 防守型 · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-option-income-us-title">卖期权收权利金当股票部分：能不能少跌、又不少赚太多？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-option-income-us-answer">
        <p className="ss-cover__summary">
          <strong>不能，两个写法都不通过。</strong>把综合策略的股票部分换成「每月卖出标普平值看跌、本金放国库券」（CBOE 的 PUT 指数），
          {data.window.start} 至 {data.window.end} 年化 {pct(C1.cagr)}，现行 {pct(B.cagr)}，少了 {pts(C1.cagr - B.cagr).replace('−', '')} 个百分点；
          最大回撤 {pct(C1.mdd)} 对 {pct(B.mdd)}，几乎没变。单独一直持有 PUT，回撤 {pct(C2.mdd)} 比标普 {pct(H.mdd)} 浅得多，但年化 {pct(C2.cagr)} 对 {pct(H.cagr)}，少得超过事先容差。
          更关键的是好成绩几乎都在 PUT 指数发布前的回测年代：前半段（{h1.label.replace('前半 ', '')}）PUT 年化 {pct(h1.C2.cagr)} 高于标普 {pct(h1.H.cagr)}，
          后半段只有 {pct(h2.C2.cagr)} 对 {pct(h2.H.cagr)}；2015 年起 {pct(s2015.C2.cagr)} 对 {pct(s2015.H.cagr)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：先读文献——Whaley（2002）发现「持股 + 卖看涨」（BXM）收益接近标普、波动只有三分之二；Ungar & Moran（2009）和 Bondarenko（2016、2019）对「国库券 + 卖看跌」（PUT）得到类似结论；
        Israelov & Nielsen（2014、2015）指出这类策略本质是「多股票 + 空波动率」，下跌时的 β 比上涨时大，所谓「下行保护」「收入」都是误解。
        这和站内 L-029 的方向相反：那是<strong>买</strong>保护、付权利金；这里是<strong>卖</strong>权利金、收别人付的那份保险费。
        两个写法都事先选「防守型」门槛：回撤要明显更浅（综合策略至少 3 个百分点、单独持有至少 10 个），年化又不能少太多（0.5 / 1.0 个百分点），还要胜过「同样波动下直接少持股票」。
        期权腿每年扣 0.40% 作费用；不做任何 VIX 择时（L-080 刚用过）。
      </p>

      <h4 className="ss-h3">主要数字</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-option-income-us-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">波动</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddPeak ? `${r.s.ddPeak.slice(0, 4)}–` : ''}{r.s.ddTrough.slice(0, 4)}）</td>
                <td className="num">{pct(r.s.vol)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：C1 的夏普更高，只是因为它把波动压到了 {pct(C1.vol)}。同样的波动，直接把现行档位再等比降一截，回撤只有 {pct(K1.mdd)}——比卖期权浅 {pts(K1.mdd - C1.mdd).replace('+', '')} 个百分点，年化只少 {pts(C1.cagr - K1.cagr).replace('+', '')}。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-option-income-us-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 综合策略 × PUT（对现行）</th>
              <th scope="col">C2 一直持有 PUT（对持有标普）</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('C1', id)
              const b = gateRow('C2', id)
              return (
                <tr key={id}>
                  <th scope="row">{id}</th>
                  <td>{a.pass ? '过' : '不过'}：{a.label}，{a.text}</td>
                  <td>{b.pass ? '过' : '不过'}：{b.label}，{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">五次危机里各跌了多少</h4>
      <TableWrap label="危机段累计收益">
        <table className="cs-table" data-testid="lab-option-income-us-crises">
          <thead>
            <tr>
              <th scope="col">危机段</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">同波动降仓</th>
              <th scope="col" className="num">PUT 本身</th>
              <th scope="col" className="num">BXM 本身</th>
              <th scope="col" className="num">标普</th>
            </tr>
          </thead>
          <tbody>
            {data.crises.map(c => (
              <tr key={c.key}>
                <th scope="row">{c.label}（{c.window[0]} 至 {c.window[1]}）</th>
                <td className="num">{pct1(c.C1)}</td>
                <td className="num">{pct1(c.B)}</td>
                <td className="num">{pct1(c.K1)}</td>
                <td className="num">{pct1(c.PUT_gross)}</td>
                <td className="num">{pct1(c.BXM_gross)}</td>
                <td className="num">{pct1(c.H)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-option-income-us-crisis-note">
        慢慢跌的熊市里卖期权有用：每个月收一次权利金，2008 年 PUT 跌 {pct1(c2008.PUT_gross)}，标普 {pct1(c2008.H)}。
        但一个月内的急跌里没用：2020 年 2 月卖出的看跌在 3 月到期时深度亏损，PUT 跌 {pct1(c2020.PUT_gross)}，比标普 {pct1(c2020.H)} 还多。
        现行综合策略最深的两次回撤正是 1987 和 2020 这种急跌，所以换成 PUT 后回撤几乎不变（最深一段变成 2018-09 至 2020-03）。
      </p>

      <h4 className="ss-h3">分段：最近还有效吗</h4>
      <TableWrap label="分段年化与回撤">
        <table className="cs-table" data-testid="lab-option-income-us-segments">
          <thead>
            <tr>
              <th scope="col">窗口（至 {data.window.end}）</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C2 PUT</th>
              <th scope="col" className="num">持有标普</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.key}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct(s.C1.cagr)} / {pct(s.C1.mdd)}</td>
                <td className="num">{pct(s.B.cagr)} / {pct(s.B.mdd)}</td>
                <td className="num">{pct(s.C2.cagr)} / {pct(s.C2.mdd)}</td>
                <td className="num">{pct(s.H.cagr)} / {pct(s.H.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        每格是「年化 / 最大回撤」。不有效：2007 年以后每一段，卖期权都比股票每年少 4 个百分点以上，2015、2020、2023 年起三段也一样。
        文献里「收益接近标普」的结论主要来自 1986–2006 年的发布前回测；这和「2018 年后期权收入基金大量卖出、权利金变薄」的讨论方向一致，但本研究没有单独检验原因。
      </p>

      <h4 className="ss-h3">利率的影响：PUT 的本金放在国库券里</h4>
      <TableWrap label="按利率环境分组">
        <table className="cs-table" data-testid="lab-option-income-us-rates">
          <thead>
            <tr>
              <th scope="col">月份分组</th>
              <th scope="col" className="num">月数</th>
              <th scope="col" className="num">国库券年化</th>
              <th scope="col" className="num">PUT 年化</th>
              <th scope="col" className="num">PUT 扣国库券</th>
              <th scope="col" className="num">标普扣国库券</th>
              <th scope="col" className="num">比值</th>
            </tr>
          </thead>
          <tbody>
            {data.rates.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.n}</td>
                <td className="num">{pct(r.rf)}</td>
                <td className="num">{pct(r.put)}</td>
                <td className="num">{pct(r.putEx)}</td>
                <td className="num">{pct(r.mktEx)}</td>
                <td className="num">{r.ratio.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-option-income-us-rates-note">
        PUT 平均收益里约 {data.rfShare.toFixed(0)}% 是国库券利息。零利率年代（2009–2015、2020–2021）收入几乎只剩权利金，加息后多出约 {pct(rate('hike').rf)} 的利息——
        但现行综合策略的现金部分同样收这份利息，所以利率高低不改变相对表现。卖权利金那部分的「性价比」在三种利率环境下都差不多（{rate('hike').ratio.toFixed(2)}–{rate('other').ratio.toFixed(2)}）：
        落后来自上涨被封顶（上涨月 β {data.beta.up.toFixed(2)}、下跌月 β {data.beta.down.toFixed(2)}，{data.beta.yearsWin[1]} 年里只有 {data.beta.yearsWin[0]} 年跑赢标普），不是利率。
      </p>

      <h4 className="ss-h3">能买到的产品（上市后，只作参考）</h4>
      <TableWrap label="期权收入 ETF">
        <table className="cs-table" data-testid="lab-option-income-us-etf">
          <thead>
            <tr>
              <th scope="col">产品</th>
              <th scope="col">窗口</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">同期 SPY 年化 / 回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.map(e => (
              <tr key={e.key}>
                <th scope="row">{e.label}</th>
                <td>{e.start} 至 {e.end}</td>
                <td className="num">{pct(e.etf.cagr)}</td>
                <td className="num">{pct(e.etf.mdd)}</td>
                <td className="num">{pct(e.spy.cagr)} / {pct(e.spy.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-option-income-us-etf-note">
        放进综合策略：{data.etfV22.start} 至 {data.etfV22.end}，现行档位 × XYLD 年化 {pct(data.etfV22.xyld.cagr)}、回撤 {pct(data.etfV22.xyld.mdd)}；现行档位 × SPY {pct(data.etfV22.spy.cagr)}、{pct(data.etfV22.spy.mdd)}。
        真实产品同样少赚、回撤也没更浅。JEPI 回撤浅一些，但它同时挑了低波动股票，不是单纯卖期权，而且只有六年多。WisdomTree 的 PutWrite ETF（PUTW）已经退市。
      </p>

      <h4 className="ss-h3">探索：10 种别的写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-option-income-us-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">对照年化差</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">后半段年化差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}（对{r.ref}）</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pts(r.dCagr)}</td>
                <td className="num">{pts(r.dMdd)}</td>
                <td className="num">{pts(r.h2dCagr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>所有卖期权写法在后半段都落后，「一半一半」（X1）只是把落后和回撤好处一起减半：年化 {pts(x('X1').dCagr)}、回撤 {pts(x('X1').dMdd)}。</li>
        <li data-testid="lab-option-income-us-x6">回撤真正明显变浅的只有 X6 领口（{pct(x('X6').mdd)}，浅 {pts(x('X6').dMdd)}）——它是<strong>买</strong>保护，每年少 {pts(x('X6').dCagr).replace('−', '')} 个百分点，与 L-029「保护是真的、但要付钱」一致。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，股票部分继续全买大盘</strong>，不建前推记录。想少跌，事先把上限定低（同波动降仓）比卖期权更直接。</li>
        <li><strong>波动风险溢价是真的</strong>：单独持有 PUT 的夏普高于标普、也略胜同波动恒定持有；只是它换不来「回撤明显更浅、年化又差不多」，2007 年后更换不来。</li>
        <li><strong>数据</strong>：PUT 1986–2006 年是 CBOE 发布前的回测，早期期权价格来源未说明；旧站总表来自网页存档。好成绩恰好出在这段，反而加强了「不通过」。</li>
        <li><strong>月末口径</strong>看不到月内回撤：按日收盘 PUT 最深跌 {pct(data.dailyMdd.put)}（{data.dailyMdd.putPeak} 至 {data.dailyMdd.putTrough}），标普 500 含息 {pct(data.dailyMdd.sptr)}。</li>
      </ul>
      <p className="ss-p">
        文献、诊断、预注册、逐条门槛与探索明细见 docs/research/option-income-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationN} 个数字，与主实现一致（最大差 {data.replicationMaxDiff}）。
        数据：CBOE 策略指数（官网现行文件与旧站总表的网页存档）；Kenneth R. French Data Library；Yahoo Finance（^SP500TR、JEPI、QYLD、XYLD、SPY）。
      </p>
    </article>
  )
}
