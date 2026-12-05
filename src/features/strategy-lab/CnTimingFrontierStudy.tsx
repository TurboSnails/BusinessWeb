import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cn-timing-frontier.json'
import ErpRsrsForwardRecord from './ErpRsrsForwardRecord'

/** L-135 A 股指数择时前沿复查（RSRS、52 周高点锚定 + 本族 8 项研究的探索格）。
 * 数字来自 docs/research/cn-timing-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!
const H = row('H')
const C1 = row('C1')
const K1 = row('K1')
const C2 = row('C2')
const seg = (label: string) => data.segments.find(s => s.label.startsWith(label))!
const post = seg('光大发表后')
const s2020 = seg('2020')
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gate = (cand: 'C1' | 'C2', id: string) => data.gates[cand].find(r => r.id === id)!

export default function CnTimingFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-cn-timing-frontier" aria-labelledby="lab-cn-timing-frontier-title" data-testid="lab-cn-timing-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1「{data.verdict.C1}」、C2「{data.verdict.C2}」· 不改仓位规则
      </p>
      <h3 id="lab-cn-timing-frontier-title">A 股指数择时前沿复查：券商 RSRS 与「离高点多远」</h3>

      <div className="ss-cover lab-answer" data-testid="lab-cn-timing-frontier-answer">
        <p className="ss-cover__summary">
          <strong>历史上有一个明显更好的防守写法，但它的好处停在了公开发表之前。</strong>光大证券 2017 年的 RSRS 择时（用每天最高价和最低价判断支撑与阻力谁更强）
          在沪深 300 全收益上 {data.window.start.slice(0, 4)} 年以来年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，一直持有只有 {pct(H.cagr)} / {pct(H.mdd)}，
          也远好于一直拿 {Math.round((C1.avgPos ?? 0) * 100)}% 仓位（{pct(K1.cagr)}）。可是从研报发表的 2017 年 5 月算起，它年化 {pct(post.C1![0])}，持有 {pct(post.H[0])}，
          回撤几乎一样；2020 年起 {pct(s2020.C1![0])} 对 {pct(s2020.H[0])}。随机挪动它的时机也常能做到同样浅的回撤，安慰剂检验不过，判「{data.verdict.C1}」。
          顶刊论文里的「离 52 周高点近就拿着」（C2）全期回撤 {pct(C2.mdd)}，但只靠 2008 年，2015 年以后反而不如持有，判「{data.verdict.C2}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>这轮做了什么</strong>：把「A 股」页签里 8 项择时研究逐项查了近年的论文和开源项目（GitHub 上的券商研报复现库 QuantsPlaybook 等），
        挑出两个最有依据、和旧写法真正不同的方法照原样冻结后回测，其余能测的改法放进探索。券商研报的回测多是看着全样本选参数、不计成本，
        这里一律信号出来后第二天收盘才成交、单边扣 0.1%、空仓部分按一年定存计息，持有标的都是沪深 300 全收益指数。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-cn-timing-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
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
                <td className="num">{r.avgPos === null ? '—' : `${Math.round(r.avgPos * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">最近是否有效</h4>
      <TableWrap label="分段年化与回撤">
        <table className="cs-table" data-testid="lab-cn-timing-frontier-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">C1 RSRS</th>
              <th scope="col" className="num">C2 52 周高点</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct(s.H[0])} / {pct(s.H[1])}</td>
                <td className="num">{s.C1 ? `${pct(s.C1[0])} / ${pct(s.C1[1])}` : '—'}</td>
                <td className="num">{s.C2 ? `${pct(s.C2[0])} / ${pct(s.C2[1])}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        格子里是「年化 / 最大回撤」。2015 年起 RSRS 还领先，主要因为躲过了 2015 年股灾；之后的震荡市里频繁进出、跟不上反弹——光大 2019 年的回顾报告自己也说过 2019 年震荡市胜率明显下滑。
        本站按研报跟踪期（{'2017-03-31 至 2019-11-13'}，价格指数）重算为年化 {pct(data.everbright.cagr)}、回撤 {pct(data.everbright.mdd)}，与研报公布的 {pct(data.everbright.paperCagr)} / {pct(data.everbright.paperMdd)} 接近，说明写法复现无误，衰减发生在那之后。
      </p>

      <h4 className="ss-h3">逐条门槛（防守型：回撤要明显浅，年化差不多）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-cn-timing-frontier-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 RSRS</th>
              <th scope="col">C2 52 周高点</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gate('C1', id)
              const b = gate('C2', id)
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
        读法：RSRS 有一半时间空仓，回撤本来就会机械地变浅；把它的进出时点随机挪动，约五分之一的情况回撤也能一样浅，所以「回撤浅很多」单独看不能证明它会择时。
        R1 后半段它的回撤只比持有浅 0.1 个百分点、年化少 0.6，勉强在容差内。
      </p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <ul className="ss-list" data-testid="lab-cn-timing-frontier-frontier">
        {data.frontier.map(f => (
          <li key={f.study}>
            <strong>{f.title}</strong>：{f.text}
          </li>
        ))}
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cn-timing-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化（持有）</th>
              <th scope="col" className="num">最大回撤（持有）</th>
              <th scope="col" className="num">比同平均仓位</th>
              <th scope="col" className="num">2020 年起比持有</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id + r.label}>
                <th scope="row">
                  {r.id} {r.label}
                  {r.end !== data.window.end ? `（到 ${r.end}）` : ''}
                </th>
                <td className="num">{pct(r.cagr)}（{pct(r.hCagr)}）</td>
                <td className="num">{pct(r.mdd)}（{pct(r.hMdd)}）</td>
                <td className="num">{r.vsK >= 0 ? '+' : '−'}{Math.abs(r.vsK).toFixed(2)}</td>
                <td className="num">{r.since2020 === null ? '—' : `${r.since2020 >= 0 ? '+' : '−'}${Math.abs(r.since2020).toFixed(2)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>研报自己挑出的最佳版本（E1 价格优化右偏标准分）历史数字最好看，但正是看着同一段数据选出来的，2020 年起同样跑输持有。</li>
        <li>开源库里的 ICU 稳健均线（E2a）每年进出近 50 次，扣成本后比简单均线还差；它的参数是在全样本上用优化算法搜出来的。</li>
        <li>息差两项研究把影子择时换成 RSRS（E10、E11）全期年化都更高，但 E10 在 2020 年起反而不如原来的朋友择时，E11 的最大回撤更深；多出来的收益主要在 2017 年以前。</li>
        <li>最有意思的一格是 E9：股债性价比便宜（ERP 处于近 5 年高位）时一律满仓、其余时间听 RSRS，2020 年起仍比持有多 {(data.explore.find(e => e.id === 'E9')?.since2020 ?? 0).toFixed(2)} 个百分点——但这是看过 C1 结果后的组合，只能等以后的数据验证。</li>
      </ul>

      <h4 className="ss-h3">保留意见</h4>
      <ul className="ss-list">
        <li>沪深 300 全收益已被站内多项研究用过，RSRS 和 52 周高点信号虽是第一次算，结论最高也只能是「历史」级别，不是样本外确认。</li>
        <li>主窗口从 2008 年初开始，持有一开始就赶上大跌，年化只有 {pct(H.cagr)}，择时在这种起点上天然占便宜；看 2015 年以后、2020 年以后两段更公平。</li>
        <li>C2 在 2006–2008 年 52 周高点与历史高点完全重合，早期回归无法区分两者（CLARIFY-1），2008 年的减仓不能算论文机制的验证。</li>
        <li>本季度 A 股确认候选按 2 个做 Holm；若同季还有其他 A 股候选，C2 的安慰剂 p {gate('C2', 'R3').text.replace('p = ', '')} 需要重算，但 C2 已因其他三项不过而不通过。</li>
        <li>最新读数（{data.latest.date}）：RSRS 值 {data.latest.rsrs.toFixed(2)}，C1 {data.latest.c1 > 0 ? '持有' : '空仓'}、C2 {data.latest.c2 > 0 ? '持有' : '空仓'}——只是展示，不作为操作建议。</li>
      </ul>

      <h4 className="ss-h3" id="lab-erp-rsrs-forward-title">E9 前推记录（L-140，2026-12-07 起）</h4>
      <p className="ss-p">
        按你的要求，把 E9「股债性价比便宜时满仓，否则听 RSRS」原样放到以后的新数据上逐日记录：每个交易日收盘后用中证指数官网的沪深 300 最高价、最低价算 RSRS，
        每月末用 L-057 前推记录同一天取到的乐咕市盈率和 10 年国债算股债性价比，当天写下目标仓位，下一交易日收盘才算成交；对照持有沪深 300 全收益，另报同平均仓位和单独 RSRS。
        判定写在记录开始之前（防守型）：满 3 年时持有遇到过 20% 以上的回撤，且回撤浅 10 个百分点、年化不比持有少 1 个百分点以上、胜过同平均仓位，才算「前推确认」。
        事先要说清楚：同样的规则回放历史，2018 年以后起算的 71 个 3 年窗口只有 2 个确认、50 个不成立——最可能的结局是「前推不成立」。不改任何仓位规则。
      </p>
      <ErpRsrsForwardRecord />
    </article>
  )
}
