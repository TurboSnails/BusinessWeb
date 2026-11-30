import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cn-gold-leg.json'

/** L-103 人民币资产组合里放黄金（防守型，对照 70/30 股债）。数字来自 docs/research/cn-gold-leg-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const num = (v: number): string => Math.abs(v).toFixed(2)
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const row = (key: string) => data.main.find(r => r.key === key)!
const H = row('H')
const B = row('B')
const K1 = row('K1')
const C1 = row('C1')
const C2 = row('C2')
const GOLD = row('GOLD')
const per = (key: string) => data.periods.find(p => p.key === key)!
const r6 = per('2015起')
const p2023 = per('2023起')
const dm10 = data.downMonths.find(d => d.key === 'le_-10')!
const dmAll = data.downMonths.find(d => d.key === 'all')!
const crisis2008 = data.crisis.find(c => c.peak.startsWith('2007'))!
const e1max = data.explore.find(e => e.label === '股 70 / 金 30')!
const ex24 = data.dropRecent.ex2024
const to18 = data.dropRecent.to2018
const geC1 = data.goldEffect.C1
const geC2 = data.goldEffect.C2

export default function CnGoldLegStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-cn-gold-leg" aria-labelledby="lab-cn-gold-leg-title" data-testid="lab-cn-gold-leg">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改任何规则
      </p>
      <h3 id="lab-cn-gold-leg-title">人民币组合里放黄金：能不能让「股票 + 国债」少跌一些？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-cn-gold-leg-answer">
        <p className="ss-cover__summary">
          <strong>不能算数。</strong>「股 60 / 国债 25 / 黄金 15」（C1）年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，比「70% 沪深 300 + 30% 国债」的 {pct(B.cagr)} / {pct(B.mdd)}
          多赚一点、少跌 {num(C1.mdd - B.mdd)} 个百分点——但少跌全部来自少放了 10% 股票：同样 60% 股票、把黄金换成国债，回撤只有 {pct(K1.mdd)}，
          比放黄金还浅 {num(geC1.mddVsK)} 个百分点。把黄金的涨跌时间随机错开，绝大多数错法回撤同样浅或更浅，说明黄金并没有在 A 股大跌时帮上忙，判「{data.verdict.C1}」。
          「股债金现金各 25」的永久组合（C2）回撤只有 {pct(C2.mdd)}，但年化 {pct(C2.cagr)}，比对照少 {num(B.cagr - C2.cagr)} 个百分点（只允许少 0.5），判「{data.verdict.C2}」。
          黄金在这里更像「低相关、自己涨」的收益来源，不是防守资产。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么做这个</strong>：常见说法是「股债组合里放 10%–25% 黄金能抗跌」，国内社区也流行沪深 300 ETF + 国债 ETF + 黄金 ETF + 货币基金的「A 股版永久组合」。
        但那些回测多从 2013 年黄金 ETF 上市起算，正好避开 2008 年、赶上近几年金价大涨。我们用 2005 年起的数据：沪深 300 全收益、上证国债指数、上海黄金交易所 Au99.99（每年扣 0.50% 模拟黄金 ETF 费用）、
        3 个月 Shibor 当现金，每月末调回目标比例，计成本、不借钱。两个比例事先写死，都按「防守型」判：回撤要比 70/30 浅 3 个百分点以上，年化最多少 0.5。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-cn-gold-leg-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">股 / 债 / 金 / 现金</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.main.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.weights}</td>
                <td>{r.kind}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-cn-gold-leg-effect">
        <strong>黄金本身贡献了什么</strong>：和「同样股票比例、黄金换成国债」比，C1 年化多 {num(geC1.annVsK)}、回撤深 {num(geC1.mddVsK)}；C2 年化多 {num(geC2.annVsK)}、回撤深 {num(geC2.mddVsK)}。
        放黄金换来的是收益，代价是回撤更深。这段时间黄金单独年化 {pct(GOLD.cagr)}，和沪深 300 的 {pct(H.cagr)} 差不多，自己也跌过 {pct1(GOLD.mdd)}。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-cn-gold-leg-gates">
          <thead>
            <tr>
              <th scope="col">C1 股 60 / 债 25 / 金 15（防守型）</th>
              <th scope="col">C2 永久组合（防守型）</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.C1.map((a, i) => {
              const b = data.gates.C2[i]
              return (
                <tr key={a.id}>
                  <td>{a.id} {a.label}：{a.pass ? '过' : '不过'}，{a.text}</td>
                  <td>{b.id} {b.label}：{b.pass ? '过' : '不过'}，{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        差值都是候选减 70/30（百分点；回撤差为正表示更浅）。安慰剂的做法：股票、国债、现金和调仓日都不动，只把黄金的日涨跌整体往后错开 1 年、1 年零 1 个月……共 230 种，
        黄金的总收益和波动不变，只破坏「黄金在 A 股大跌时怎么走」。C1 的真实回撤在 230 种里排在偏深的一侧，C2 也一样。
      </p>

      <h4 className="ss-h3">分段看，特别是最近</h4>
      <TableWrap label="分段收益与最大回撤">
        <table className="cs-table" data-testid="lab-cn-gold-leg-periods">
          <thead>
            <tr>
              <th scope="col">时间段</th>
              <th scope="col" className="num">持有沪深 300</th>
              <th scope="col" className="num">70/30 股债</th>
              <th scope="col" className="num">60/40 股债</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">黄金单独</th>
            </tr>
          </thead>
          <tbody>
            {data.periods.map(p => (
              <tr key={p.key}>
                <th scope="row">{p.label}（{p.measure}）</th>
                <td className="num">{pct(p.H.ret)} / {pct(p.H.mdd)}</td>
                <td className="num">{pct(p.B.ret)} / {pct(p.B.mdd)}</td>
                <td className="num">{pct(p.K1.ret)} / {pct(p.K1.mdd)}</td>
                <td className="num">{pct(p.C1.ret)} / {pct(p.C1.mdd)}</td>
                <td className="num">{pct(p.C2.ret)} / {pct(p.C2.mdd)}</td>
                <td className="num">{pct(p.GOLD.ret)} / {pct(p.GOLD.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        每格是「收益 / 段内最大回撤」。2015 年起 C1 年化 {pct(r6.C1.ret)}、回撤 {pct(r6.C1.mdd)}，仍比 70/30 好；但和 60/40 比回撤还是略深。
        2023 年起 C1 的回撤（{pct(p2023.C1.mdd)}）反而比 70/30（{pct(p2023.B.mdd)}）深，来自 2026 年初金价急跌。近几年 C1、C2 多赚，主要靠 2019 年以后人民币金价大涨。
      </p>

      <h4 className="ss-h3">A 股大跌的时候，黄金在干什么</h4>
      <TableWrap label="按沪深 300 月收益分组">
        <table className="cs-table" data-testid="lab-cn-gold-leg-down">
          <thead>
            <tr>
              <th scope="col">沪深 300 当月</th>
              <th scope="col" className="num">月数</th>
              <th scope="col" className="num">沪深 300 平均</th>
              <th scope="col" className="num">黄金平均（上涨月份占比）</th>
              <th scope="col" className="num">国债平均（上涨月份占比）</th>
            </tr>
          </thead>
          <tbody>
            {data.downMonths.map(d => (
              <tr key={d.key}>
                <th scope="row">{d.label}</th>
                <td className="num">{d.n}</td>
                <td className="num">{pct(d.H)}</td>
                <td className="num">{pct(d.gold)}（{d.goldPos}%）</td>
                <td className="num">{pct(d.bond)}（{d.bondPos}%）</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        平时黄金每月平均涨 {pct(dmAll.gold)}，可是沪深 300 跌 10% 以上的 {dm10.n} 个月里黄金平均反而跌 {pct(-dm10.gold)}，只有一半月份是涨的；国债在这些月份 {dm10.bondPos}% 是涨的。
        最差的 {data.worstDays.n} 个交易日（沪深 300 平均 {pct(data.worstDays.H)}），黄金当天平均 {pct(data.worstDays.goldSameDay)}，之后 15 个交易日也只涨 {pct(data.worstDays.goldNext15)}。
        能对冲 A 股的是国债，黄金只是和股票关系不大。
      </p>

      <h4 className="ss-h3">四次大跌里各亏多少</h4>
      <TableWrap label="大跌段">
        <table className="cs-table" data-testid="lab-cn-gold-leg-crisis">
          <thead>
            <tr>
              <th scope="col">大跌段（沪深 300 跌 ≥ 20%）</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">70/30</th>
              <th scope="col" className="num">60/40</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">黄金段内</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.peak}>
                <th scope="row">{c.peak.slice(0, 7)} 至 {c.trough.slice(0, 7)}</th>
                <td className="num">{pct1(c.H)}</td>
                <td className="num">{pct1(c.B)}</td>
                <td className="num">{pct1(c.K1)}</td>
                <td className="num">{pct1(c.C1)}</td>
                <td className="num">{pct1(c.C2)}</td>
                <td className="num">{pct1(c.gold)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        最深的 2007–2008 年那次，人民币金价自己跌了 {pct1(-crisis2008.gold)}，C1 亏 {pct1(-crisis2008.C1)}，不如不放黄金的 60/40（{pct1(-crisis2008.K1)}）。
        只有 2021–2024 年的慢熊里黄金大涨，放黄金才比放国债少亏。
      </p>

      <h4 className="ss-h3">去掉最近几年还成立吗</h4>
      <ul className="ss-list" data-testid="lab-cn-gold-leg-drop">
        <li>只算到 2023 年底（去掉 2024–2026 年金价大涨）：C1 回撤仍浅 {num(ex24.C1.D1)}、年化 {pts(ex24.C1.D2)}，三条主门槛照样过；C2 年化 {pts(ex24.C2.D2)}，照样不过。判定不变。</li>
        <li>只算 2005–2018 年（黄金这轮大涨之前）：C1 年化 {pts(to18.C1.D2)}，几乎没有收益优势；C2 少 {num(to18.C2.D2)}。</li>
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cn-gold-leg-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">比 70/30：年化 / 回撤</th>
              <th scope="col" className="num">2015 年起比 70/30</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.label}>
                <th scope="row">{e.key} {e.label}</th>
                <td className="num">{pct(e.cagr)}</td>
                <td className="num">{pct(e.mdd)}</td>
                <td className="num">{pts(e.dCagr)} / {pts(e.dMdd)}</td>
                <td className="num">{pts(e.dCagrR6)} / {pts(e.dMddR6)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>最能说明问题的是 E1</strong>：股票固定 70%、只把国债换成黄金，换得越多年化越高、回撤越深（全换成黄金：年化多 {num(e1max.dCagr)}、回撤深 {num(e1max.dMdd)}），2015 年起也一样。黄金在人民币组合里是「加收益」，不是「降回撤」。</li>
        <li>「股债金各三分之一」「永久组合每年调一次」的数字看起来不错，但都是看完全部格子后才注意到的，而且少跌同样主要靠股票少；只能当线索，不能采用。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则，不建前推。</strong>想让股债组合少跌，降低股票比例、多放国债更直接；放黄金换来的是收益和分散，不是大跌时的保护。</li>
        <li><strong>黄金的高收益不一定能延续</strong>：这 22 年人民币黄金年化和沪深 300 几乎一样，主要来自 2019 年以后的大涨；经典研究认为金价高位之后收益偏低。2026 年金价已经从高点急跌。</li>
        <li>和同样年化的股债组合比，放黄金的组合回撤确实浅得多（C1 浅 {num(data.frontier.C1.mddDiff)} 个百分点），但那要以黄金继续赚到和股票一样多为前提。</li>
        <li>能实际买到：2013 年起把黄金换成华安黄金 ETF 的真实价格，C1 年化 {pct(data.etf.C1.etf.cagr)}（指数口径 {pct(data.etf.C1.au.cagr)}），差别很小。国债用的是交易所国债指数（中等期限），不是长期国债；现金按 3 个月 Shibor，比货币基金略高。</li>
        <li>这份数据以前被站内其他研究用过，作者也大致知道金价历史，最好也只能判「历史未证伪」，这次连这一级都没到。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细都记在研究登记 {data.study} 里。第二实现独立重算 {data.replication.fields} 个关键数字，与主实现一致（最大相对差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数（沪深 300 全收益）、上海证券交易所与上海黄金交易所（经东方财富）、全国银行间同业拆借中心（Shibor）。
      </p>
    </article>
  )
}
