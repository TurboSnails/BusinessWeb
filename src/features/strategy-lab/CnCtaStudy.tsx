import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cn-cta.json'

/** L-101 国内商品期货趋势跟踪作 A 股组合的分散腿。数字来自 docs/research/cn-cta-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const row = (key: string) => data.main.find(r => r.key === key)!
const H = row('H')
const B = row('B')
const C1 = row('C1')
const C2 = row('C2')
const ls = data.sleeve.find(s => s.key === 'ls')!
const bond = data.sleeve.find(s => s.key === 'bond')!
const e1a = data.explore.find(e => e.key === 'E1a')!
const e8 = data.explore.find(e => e.key === 'E8')!

export default function CnCtaStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-cn-cta" aria-labelledby="lab-cn-cta-title" data-testid="lab-cn-cta">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改任何规则
      </p>
      <h3 id="lab-cn-cta-title">国内商品期货趋势跟踪：能不能代替国债，做 A 股组合的分散腿？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-cn-cta-answer">
        <p className="ss-cover__summary">
          <strong>不能。</strong>把「70% 沪深 300 + 30% 国债」里的国债换成南华商品指数 12 个月趋势：多空版（C1，防守型）年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，
          对照 {pct(B.cagr)} / {pct(B.mdd)}，回撤只浅 {pts(C1.mdd - B.mdd)} 个百分点（要 3 个）；只做多版（C2，进攻型）年化 {pct(C2.cagr)}，只多 {pts(C2.cagr - B.cagr)} 个百分点（要 1 个），
          回撤还深 {pts(B.mdd - C2.mdd)}。两个都判「不通过」，信号晚一个月就更差。原因是期货腿本身太弱：趋势多空单独看 {data.window.start.slice(0, 4)} 年以来年化只有 {pct(ls.cagr)}，
          2016 年以后是 {pct(ls.half2)}，而国债稳定拿到 {pct(bond.cagr)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么做这个</strong>：美国研究里「管理期货（趋势跟踪）」是唯一一直能给组合加分的模块，但国内资金买不到美国的管理期货 ETF。国内能用公开数据构造的最接近的东西，
        是南华商品指数（约 20 个商品期货、已处理换月）上的时间序列动量：过去 12 个月涨了就做多、跌了就做空（Moskowitz 等 2012；Hurst 等 2017 说它在股市危机里多半赚钱）。
        不借钱：期货名义每月调仓时等于分给它的资金，保证金按 20% 冻结不计息，其余放货币；期货单边成本 0.05%、换月每年 0.40%。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-cn-cta-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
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
                <td>{r.kind}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">一直持有沪深 300 是 {pct(H.cagr)} / {pct(H.mdd)}：光是放 30% 国债就让回撤浅了 {pts(B.mdd - H.mdd)} 个百分点，商品趋势没有比国债做得更好。</p>

      <h4 className="ss-h3">分段看，特别是最近</h4>
      <TableWrap label="分段收益与最大回撤">
        <table className="cs-table" data-testid="lab-cn-cta-periods">
          <thead>
            <tr>
              <th scope="col">时间段</th>
              <th scope="col" className="num">持有沪深 300</th>
              <th scope="col" className="num">70/30 股债</th>
              <th scope="col" className="num">C1 多空</th>
              <th scope="col" className="num">C2 只做多</th>
            </tr>
          </thead>
          <tbody>
            {data.periods.map(p => (
              <tr key={p.key}>
                <th scope="row">{p.label}（{p.measure}）</th>
                <td className="num">{pct(p.H.ret)} / {pct(p.H.mdd)}</td>
                <td className="num">{pct(p.B.ret)} / {pct(p.B.mdd)}</td>
                <td className="num">{pct(p.C1.ret)} / {pct(p.C1.mdd)}</td>
                <td className="num">{pct(p.C2.ret)} / {pct(p.C2.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        每格是「收益 / 段内最大回撤」。帮上忙的是 2015 年（商品全年下跌，做空赚钱）和 2021–2023 年的慢熊；帮倒忙的是 2018 年（商品先涨后跌来回打脸）、2016 年供给侧改革大反转、2020 年商品翻多。
        2008 年帮得很少：A 股 2007 年 10 月就开始跌，商品到 2008 年 7 月才见顶，趋势到秋天才转成做空，股市大半已经跌完。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-cn-cta-gates">
          <thead>
            <tr>
              <th scope="col">C1 防守型（回撤要明显浅，年化差不多）</th>
              <th scope="col">C2 进攻型（年化要明显高，回撤差不多）</th>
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
      <p className="ss-p">差值都是候选减对照（百分点；回撤差为正表示更浅）。把每月的多空方向随机错开 234 种，C1 的回撤排在中间，C2 的年化也排在中间——方向本身没有看准的迹象。</p>

      <h4 className="ss-h3">期货腿单独看（这 30% 本身）</h4>
      <TableWrap label="期货腿单独">
        <table className="cs-table" data-testid="lab-cn-cta-sleeve">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">波动</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">前半 / 后半年化</th>
              <th scope="col" className="num">与沪深 300 相关</th>
            </tr>
          </thead>
          <tbody>
            {data.sleeve.map(s => (
              <tr key={s.key}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct(s.cagr)}</td>
                <td className="num">{pct1(s.vol)}</td>
                <td className="num">{pct1(s.mdd)}</td>
                <td className="num">{pct(s.half1)} / {pct(s.half2)}</td>
                <td className="num">{s.corrH.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        趋势腿和股票确实不相关，但「不相关」要靠它自己有正收益才能换来更浅的回撤。国内 12 个月商品趋势的钱主要来自做多一侧，做空长期亏钱（这和 Huang 等 2020 对时间序列动量的批评一致）；
        2016 年以后南华商品自己涨得多，趋势多空反而亏。{data.months.long} 个月做多、{data.months.short} 个月做空。
      </p>

      <h4 className="ss-h3">三次大跌里各亏多少</h4>
      <TableWrap label="大跌段">
        <table className="cs-table" data-testid="lab-cn-cta-crisis">
          <thead>
            <tr>
              <th scope="col">大跌段（沪深 300 跌 ≥ 20%）</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">70/30 股债</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.peak}>
                <th scope="row">{c.peak.slice(0, 7)} 至 {c.trough.slice(0, 7)}</th>
                <td className="num">{pct1(c.H)}</td>
                <td className="num">{pct1(c.B)}</td>
                <td className="num">{pct1(c.C1)}</td>
                <td className="num">{pct1(c.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">多空版三段都比股债少亏一点，方向和「危机里趋势多半赚钱」一致，但幅度远不够，最深的一次（2008）帮得最少。</p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cn-cta-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">比股债：年化 / 回撤</th>
              <th scope="col" className="num">2015 年起：年化 / 回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.key}>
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
        <li><strong>只看过去 1 个月</strong>的多空（E1a）最好看：年化多 {pts(e1a.dCagr)}、回撤浅 {pts(e1a.dMdd)}，2015 年起仍多 {pts(e1a.dCagrR6)}。有论文说国内商品趋势的最佳回看期就是 1 个月（Ham 等 2019），但这是看完 13 格才挑出的最好一格，只能当线索，要用得另立预注册、拿以后的数据检验。</li>
        <li>一直做多南华商品（E8）2015 年起年化多 {pts(e8.dCagrR6)}，但回撤深 {pts(-e8.dMddR6)}：最近几年的好处来自商品自己涨，不是趋势择时。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则，不建前推。</strong>A 股组合的非股票部分，放国债仍然比放南华商品 12 个月趋势好或差不多。</li>
        <li><strong>只测了一个综合指数</strong>：专业 CTA 是几十个品种各自看趋势、按波动配权，还有短周期和期限结构策略；南华单品种指数免费数据只到 2021 年，主力连续合约不处理换月，所以这里的结论只适用于「南华综合指数 12 个月趋势」这种简单写法，不能用来评价国内 CTA 私募。</li>
        <li><strong>个人能不能做</strong>：普通商品期货个人开户没有资金门槛、可以做空，但复制约 20 个品种要几十万元以上；只做多可以用豆粕、有色、能化期货 ETF 拼一个粗略版本。</li>
        <li>南华有两个官方数据源，2015–2016 年有几段数值不一致；换成另一个源重算，判定不变（C1 回撤只浅 {pts(data.robustApi.D1)}，C2 年化只多 {pts(data.robustApi.O1)}）。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/cn-cta-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replication.fields} 个关键数字，与主实现一致（最大相对差 {data.replication.maxDiff.toExponential(1)}）。
        数据：南华期货（南华商品指数）、中证指数、上海证券交易所（经东方财富）、全国银行间同业拆借中心（Shibor）。
      </p>
    </article>
  )
}
