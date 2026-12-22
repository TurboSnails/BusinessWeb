import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/strategy-optimize.json'
import SectorMfForwardRecord from './SectorMfForwardRecord'
import RecheckNote from './RecheckNote'

/** L-077 综合策略组合层优化。数字来自 docs/research/strategy-optimize-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { K1, K2, B, H } = data.main
const e3 = data.explore.find(r => r.id === 'E3')!
const gateIds = data.gates.K1.rows.map(r => r.id)
const k2Gate = (id: string) => data.gates.K2.rows.find(r => r.id === id)

const MAIN_ROWS = [
  { key: 'K1', label: 'K1 股票部分换成板块轮动', s: K1 },
  { key: 'K2', label: 'K2 K1 + 现金部分放管理期货（最多 15%）', s: K2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]

export default function StrategyOptimizeStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-strategy-optimize" aria-labelledby="lab-strategy-optimize-title" data-testid="lab-strategy-optimize">
      <p className="lab-status">{data.date} · {data.study} · 预注册 {data.prereg} · 不通过（回撤超限）· 不改综合策略</p>
      <h3 id="lab-strategy-optimize-title">综合策略组合优化：把通过检验的模块组合进现行策略</h3>
      <RecheckNote id="L-077" />

      <div className="ss-cover lab-answer" data-testid="lab-strategy-optimize-answer">
        <p className="ss-cover__summary">
          <strong>按收益看更好，按回撤条件看不行。</strong>档位不变、股票部分换成板块轮动，{data.window.start} 至 {data.window.end} 年化 {pct(K1.cagr)}；
          再把空着的现金放一部分管理期货，年化 {pct(K2.cagr)}。现行 {pct(B.cagr)}，持有标普 {pct(H.cagr)}。
          但最大回撤 {pct(K1.mdd)} / {pct(K2.mdd)}，比现行（{pct(B.mdd)}）深 1.7–2.2 个百分点，超过事先定的 1 个百分点，按规则两个都判「不通过」。
          而且好处主要在 2010 年以前：2010 年后两者年化 {pct(K1.post2010)} / {pct(K2.post2010)}，持有标普 {pct(H.post2010)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：先找现行策略的弱点，再看哪些「通过检验 / 部分成立」的模块正好擅长这些时段，发散出 16 种组合，
        事先选定最有道理、模块和参数最少的两种做确认（K1、K2），其余 14 种只作探索。所有序列沿用组合诊断（L-061）的统一月末口径；预注册在算任何组合之前提交。
      </p>

      <h4 className="ss-h3">现行策略的三个弱点</h4>
      <ul className="ss-list" data-testid="lab-strategy-optimize-weak">
        <li><strong>牛市全部落后</strong>：1973 年以来 9 段牛市每段都少赚，牛市占 84% 的月份；落后最多的是谷底后第一年（1975、1991、2009、2020），宏观数据最差时档位回升慢。</li>
        <li><strong>一两个月的急跌几乎全吃</strong>：1987、1998、2020 年发生在进攻档，月度规则来不及降仓；全期最大回撤就是 1987 年。</li>
        <li><strong>空着的仓位只拿国库券</strong>：平均约三成资金放现金，熊市里是保护，牛市里是纯拖累。</li>
      </ul>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-strategy-optimize-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">1987–2009 年化</th>
              <th scope="col" className="num">2010 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.s.pre2010)}</td>
                <td className="num">{pct(r.s.post2010)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-strategy-optimize-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">K1 板块轮动</th>
              <th scope="col">K2 + 管理期货</th>
            </tr>
          </thead>
          <tbody>
            {gateIds.map(id => {
              const a = data.gates.K1.rows.find(r => r.id === id)!
              const b = k2Gate(id)
              return (
                <tr key={id}>
                  <th scope="row">{a.label}</th>
                  <td>{a.pass ? '过' : '不过'}：{a.text}</td>
                  <td>{b ? `${b.pass ? '过' : '不过'}：${b.text}` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：收益这一侧很一致——两半、晚一个月、成本翻倍、长窗口、去掉最好一年，年化都高于现行；选板块确实有用（随机换板块标签 1,000 次，p {data.placebo.k1LabelP.toFixed(3)}）。
        失败全部来自回撤：1987 年 10 月和 2020 年 3 月的急跌里，板块轮动持有的三个行业比宽基跌得更多。管理期货的好处来自它本身的平均收益，把它的时间随机错开也差不多（p {data.placebo.k2TimeP.toFixed(2)}），说明不是「在降仓时恰好赚钱」。
      </p>

      <TableWrap label="危机段累计收益">
        <table className="cs-table" data-testid="lab-strategy-optimize-crises">
          <thead>
            <tr>
              <th scope="col">段</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">K1</th>
              <th scope="col" className="num">K2</th>
            </tr>
          </thead>
          <tbody>
            {data.crises.map(c => (
              <tr key={c.id}>
                <th scope="row">{c.label}</th>
                <td className="num">{pct(c.H)}</td>
                <td className="num">{pct(c.B)}</td>
                <td className="num">{pct(c.K1)}</td>
                <td className="num">{pct(c.K2)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">牛市 {data.lastBull.first} 至 {data.lastBull.last}</th>
              <td className="num">{pct(data.lastBull.H)}</td>
              <td className="num">{pct(data.lastBull.B)}</td>
              <td className="num">{pct(data.lastBull.K1)}</td>
              <td className="num">{pct(data.lastBull.K2)}</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>长熊市明显更好</strong>：2000–02、2008、2022 年组合都比现行少亏很多，K2 在 2022 年几乎不亏。</li>
        <li><strong>急跌更差</strong>：1987、2020 年组合都比现行多亏。</li>
        <li><strong>近几年的牛市更差</strong>：2022-10 以来涨幅集中在少数大盘股，板块轮动没跟上，组合比现行还少赚约 19 个百分点。</li>
        <li data-testid="lab-strategy-optimize-etf">
          <strong>能买到的版本几乎没有增量</strong>：换成 9 只板块 ETF，{data.etf.start} 起 K1 年化 {pct(data.etf.K1etf)}，现行 {pct(data.etf.B)}（用研究里的行业组合是 {pct(data.etf.K1kf)}）；
          K2 {pct(data.etf.K2etf)}，多出来的主要是管理期货。ETF 版的超额集中在现行已经降仓的月份，放进档位框架后被稀释。
        </li>
      </ul>

      <h4 className="ss-h3">探索：14 种写法，另附上限 80% 对照（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-strategy-optimize-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">对现行（百分点）</th>
              <th scope="col" className="num">对持有（百分点）</th>
              <th scope="col" className="num">回撤差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}{r.window !== data.window.start ? `（${r.window} 起）` : ''}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pts(r.dB)}</td>
                <td className="num">{pts(r.dH)}</td>
                <td className="num">{pts(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>股票部分换成板块轮动的写法回撤都更深</strong>（深 1.3–2.9 个百分点）；只动现金部分的写法，回撤都在 1 个百分点以内。</li>
        <li data-testid="lab-strategy-optimize-e3">
          <strong>最有意思的一格</strong>：股票部分不动，空着的仓位全部放管理期货（平均约 {data.e3.avgMf}%），年化 {pct(e3.cagr)}、回撤 {pct(e3.mdd)}，只比现行深 {Math.abs(e3.dMdd).toFixed(2)} 个百分点；
          晚一个月 {pct(data.e3.lateCagr)}、成本翻倍 {pct(data.e3.cost2Cagr)} 也还高。但它是看过 14 格后挑出来的，管理期货时间随机错开也差不多（p {data.e3.timeP.toFixed(2)}），
          2010 年后年化 {pct(data.e3.post2010)} 跑不赢持有标普。想认真检验，只能用以后的实盘数据另做预注册。
        </li>
        <li><strong>其他</strong>：按档位开关板块或防守倾斜、破位封顶、恐慌时换白银（月度近似）、海外风格轮动都没有增量；上限 80% 回撤浅 4 个百分点但年化少 1.4；风险平价夏普最高但年化只有约 7.6%；模块全部叠加年化最高、回撤也最深。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改</strong>，当时也没有建前推记录（只有「历史未证伪」的候选才进前推）。板块轮动、管理期货各自的影子记录照常。原判定「不通过」不变。</li>
        <li><strong>2026-12-06 补建 K2 的前推记录（L-141，见下）</strong>：按你新定的目标（和一直拿着 SPY 比，年化多赚的百分点要大于最大回撤多跌的百分点，年化最多少 1 个百分点）重新看，K2 1987–2026 年对持有标普年化多 1.90、回撤浅 28.05 个百分点。前推改用能买到的 9 只板块 ETF 和 DBMF / KMLM：同样规则放回 2000–2026 年，年化 9.55%、回撤 −19.91%，持有 SPY 8.17% / −50.78%；但 2010 年以后 10.63% 对 14.02%，少 3.4 个百分点。</li>
        <li><strong>样本都已看过</strong>：美国 1973–2026 和这些模块都反复用过，本研究本来最高也只能判「历史未证伪」。</li>
        <li><strong>口径</strong>：月末收益，看不到月内回撤（按日算 1987、2020 年会更深）；持有标普用 Ken French 大盘代理；板块轮动用不可直接买的行业组合，管理期货是 AQR 因子模拟收益（扣 1.5%/年）。</li>
      </ul>
      <p className="ss-p">
        预注册、诊断、逐条门槛和探索明细见 docs/research/strategy-optimize-2026-11-30/（IDEAS、SPEC、RESULTS）。第二实现与主实现逐项一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：AQR Capital Management, LLC.；Kenneth R. French Data Library；FRED；World Bank。
      </p>

      <SectorMfForwardRecord />
    </article>
  )
}
