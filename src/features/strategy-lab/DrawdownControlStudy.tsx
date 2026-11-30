import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/drawdown-control.json'

/** L-105 按自己账户回撤减仓（回撤止损 / 棘轮 CPPI）。数字来自 docs/research/drawdown-control-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const cum1 = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const { H, B, C1, C2, VT3 } = data.main
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const reb = (label: string) => data.rebound.find(r => r.label === label)!
const K2 = data.comparators.C2.K
const Bs2 = data.comparators.C2.Bs

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 回撤止损：账户跌 10% 降到三成，回到 5% 以内恢复', s: C1 },
  { key: 'C2', label: 'C2 棘轮 CPPI：保护线 = 历史高点的 80%，乘数 5', s: C2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'VT3', label: '对照：波动率目标（L-019 VT3 的月末写法）', s: VT3 },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]
const SER = ['H', 'B', 'C1', 'C2', 'VT3'] as const
const SER_LABEL: Record<(typeof SER)[number], string> = { H: '持有标普', B: '现行', C1: 'C1', C2: 'C2', VT3: '波动率目标' }

export default function DrawdownControlStudy(): JSX.Element {
  const r87 = reb('涨 1987–88')
  const r09 = reb('涨 2009–10')
  const r20 = reb('涨 2020–21')
  const i1 = data.increment.C1
  const i2 = data.increment.C2
  return (
    <article className="ss-section lab-study" id="lab-drawdown-control" aria-labelledby="lab-drawdown-control-title" data-testid="lab-drawdown-control">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 防守型 · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不是新证据 · 不改综合策略
      </p>
      <h3 id="lab-drawdown-control-title">按自己账户回撤减仓：止损与组合保险（CPPI）</h3>

      <div className="ss-cover lab-answer" data-testid="lab-drawdown-control-answer">
        <p className="ss-cover__summary">
          <strong>不管用，也不是新东西。</strong>在现行综合策略上再加一条「账户跌多了就减仓」的规则，按月末执行：
          C1（跌 10% 降到三成）年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，比现行（{pct(B.cagr)} / {pct(B.mdd)}）少赚还更深；
          C2（经典组合保险）回撤 {pct(C2.mdd)}，只浅 {(C2.mdd - B.mdd).toFixed(2)} 个百分点（门槛 3），年化少 {(B.cagr - C2.cagr).toFixed(2)} 个百分点，
          还跑输同样平均仓位的恒定组合（{pct(K2.cagr)}）。两个都判「不通过」。少跌的那一点全部来自现有趋势 / 波动信号已经在减仓的月份；
          代价是 1987、2009、2020 年三次反弹都少赚一大截。
        </p>
      </div>

      <p className="ss-p">
        <strong>想检验什么</strong>：用户目标是「跑赢的同时回撤比大盘小」，最直接的办法似乎是看自己账户——跌多了就减。
        文献给的答案是有条件的：收益像随机游走时，止损一定降低收益（Kaminski–Lo 2014）；只有存在动量、跌了还会接着跌时才有用；
        组合保险（Black–Jones 1987、Perold–Sharpe 1988）在单边趋势里好、在 V 形反弹里吃亏；1987 年股灾时，同一条规则让大家一起卖，单日暴跌直接击穿了保护线。
        现行 v2.2 已经用十个月均线吃掉了大部分「跌了还会跌」的动量，所以这次重点是看有没有<strong>增量</strong>。
        参数全部按文献事先写死（10% ≈ 半年收益的 1 个标准差；保护线 80% 对应最大回撤 20%；乘数 5 让账户在新高时不砍满仓档），预注册在算任何组合之前提交。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}，月末口径，不借钱）</h4>
      <TableWrap label="候选与现行、对照比较">
        <table className="cs-table" data-testid="lab-drawdown-control-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.trough?.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.avgShare.toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>C1 为什么比现行还深</strong>：2018 年底账户跌破 10%，2019 年整年停在三成股票、一直没回到高点；2020 年 2–3 月的急跌就叠在 2018 年的旧回撤上。
          现行在 2019 年已经创了新高。减仓之后自己更难回本，这就是「路径依赖」。
        </li>
        <li>
          <strong>同样平均仓位比一比</strong>：把现行直接按比例缩到 C2 的平均仓位（{data.comparators.C2.share}% 股票），年化 {pct(Bs2.cagr)}、回撤 {pct(Bs2.mdd)}——
          比 C2 多赚 {(Bs2.cagr - C2.cagr).toFixed(2)} 个百分点，回撤只深 {(C2.mdd - Bs2.mdd).toFixed(2)}。简单少拿一点股票几乎一样好。
        </li>
        <li>波动率目标（波动高就按比例减仓）在这里回撤 {pct(VT3.mdd)}，比两个候选都浅得多，因为它在下跌<strong>当中</strong>就减了；但它在 L-019 已按预注册判不通过，这里只作对照。</li>
      </ul>

      <h4 className="ss-h3">逐条门槛（防守型）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-drawdown-control-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 回撤止损</th>
              <th scope="col">C2 棘轮 CPPI</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('C1', id)
              const b = gateRow('C2', id)
              return (
                <tr key={id}>
                  <th scope="row">{id} {a.label}</th>
                  <td>{a.pass ? '过' : '不过'}：{a.text}</td>
                  <td>{b.pass ? '过' : '不过'}：{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">是不是新证据</h4>
      <TableWrap label="与现有信号的重合">
        <table className="cs-table" data-testid="lab-drawdown-control-overlap">
          <thead>
            <tr>
              <th scope="col">项目</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">比现行少拿股票的月数</th><td className="num">{i1.nDerisk}</td><td className="num">{i2.nDerisk}</td></tr>
            <tr><th scope="row">其中趋势破位或波动偏高的比例（全部月份 {i1.base}%）</th><td className="num">{i1.overlap}%</td><td className="num">{i2.overlap}%</td></tr>
            <tr><th scope="row">回撤改善（百分点，正 = 更浅）</th><td className="num">{pts(i1.deltaMdd)}</td><td className="num">{pts(i2.deltaMdd)}</td></tr>
            <tr><th scope="row">只在重合月份减仓的回撤改善</th><td className="num">{pts(i1.ovDeltaMdd)}</td><td className="num">{pts(i2.ovDeltaMdd)}</td></tr>
            <tr><th scope="row">只在不重合月份减仓的回撤改善</th><td className="num">{pts(i1.newDeltaMdd)}</td><td className="num">{pts(i2.newDeltaMdd)}</td></tr>
            <tr><th scope="row">判定</th><td>{i1.newEvidence ? '有增量' : '不是新证据'}</td><td>{i2.newEvidence ? '有增量' : '不是新证据'}</td></tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-drawdown-control-overlap-note">
        C2 少跌的 {pts(i2.deltaMdd)} 个百分点全部来自现有信号也在报警的月份（实际就是 1987 年 11 月：10 月股灾后波动和趋势都已报警）；在其他月份减仓对最大回撤没有作用。
        C1 的理由：{i1.reasons.join('；')}。
      </p>

      <h4 className="ss-h3">跌后减仓、错过反弹</h4>
      <TableWrap label="下跌与反弹段累计收益">
        <table className="cs-table" data-testid="lab-drawdown-control-rebound">
          <thead>
            <tr>
              <th scope="col">段</th>
              {SER.map(k => <th key={k} scope="col" className="num">{SER_LABEL[k]}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.rebound.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {SER.map(k => <td key={k} className="num">{cum1(r[k].cum)}（{r[k].share}%）</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        括号里是该段平均股票比例。三次反弹 C1 比现行分别少赚 {(r87.B.cum - r87.C1.cum).toFixed(1)}、{(r09.B.cum - r09.C1.cum).toFixed(1)}、{(r20.B.cum - r20.C1.cum).toFixed(1)} 个百分点，
        C2 少赚 {(r87.B.cum - r87.C2.cum).toFixed(1)}、{(r09.B.cum - r09.C2.cum).toFixed(1)}、{(r20.B.cum - r20.C2.cum).toFixed(1)}；而下跌时几乎没少跌（2008 年现行已在三成，2020 年 2 月账户还没跌够 10%）。
        月度看账户的规则天然是「跌完才减、涨了才加」。
      </p>

      <h4 className="ss-h3">换个起点会怎样</h4>
      <p className="ss-p" data-testid="lab-drawdown-control-path">
        从 1973 年到 2016 年每个月各起步一次、各算 10 年（{data.path['120'].C2.n} 个起点）：C2 有 {data.path['120'].C2.shareBetter}% 的起点回撤更浅，
        但浅 3 个百分点以上的只有 {data.path['120'].C2.share3}%，年化差中位数 {pts(data.path['120'].C2.dCagr50)}；
        C1 只有 {data.path['120'].C1.shareBetter}% 的起点回撤更浅，年化差中位数 {pts(data.path['120'].C1.dCagr50)}。结论不依赖从哪年开始。
      </p>

      <h4 className="ss-h3">分段</h4>
      <TableWrap label="分段年化与回撤">
        <table className="cs-table" data-testid="lab-drawdown-control-segments">
          <thead>
            <tr>
              <th scope="col">段</th>
              {SER.map(k => <th key={k} scope="col" className="num">{SER_LABEL[k]}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.segments.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {SER.map(k => <td key={k} className="num">{pct(r[k].cagr)} / {pct(r[k].mdd)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：11 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-drawdown-control-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">对现行年化</th>
              <th scope="col" className="num">对现行回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pts(r.dCagr)}</td>
                <td className="num">{pts(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">没有一格同时做到少跌 3 个百分点、少赚不超过 0.5。单独用在大盘上，止损 / 组合保险能把回撤从约 −50% 砍到 −26% / −28%，但都不如现行综合策略——现行已经做了这件事。</p>

      <h4 className="ss-h3">附：沪深 300 全收益（只报告，不判定）</h4>
      <TableWrap label="沪深 300 全收益上的同一规则">
        <table className="cs-table" data-testid="lab-drawdown-control-cn">
          <thead>
            <tr>
              <th scope="col">写法（{data.cn.window[0]} 至 {data.cn.window[1]}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">平均股票</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">持有沪深 300</th><td className="num">{pct(data.cn.H.cagr)}</td><td className="num">{pct(data.cn.H.mdd)}</td><td className="num">100%</td></tr>
            <tr><th scope="row">C1 回撤止损</th><td className="num">{pct(data.cn.C1.cagr)}</td><td className="num">{pct(data.cn.C1.mdd)}</td><td className="num">{data.cn.C1.avgShare.toFixed(0)}%</td></tr>
            <tr><th scope="row">C2 棘轮 CPPI</th><td className="num">{pct(data.cn.C2.cagr)}</td><td className="num">{pct(data.cn.C2.mdd)}</td><td className="num">{data.cn.C2.avgShare.toFixed(0)}%</td></tr>
            <tr><th scope="row">同平均仓位恒定（对 C2）</th><td className="num">{pct(data.cn.C2.K.cagr)}</td><td className="num">{pct(data.cn.C2.K.mdd)}</td><td className="num">{data.cn.C2.avgShare.toFixed(0)}%</td></tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        A 股上同样的规则明显有用，和「有动量 / 暴涨暴跌时止损才有用」的理论一致；但只有一个 21 年样本，结果由 2008、2015 年两三次崩盘决定，C1 曾连续 7 年停在三成，没有做任何门槛检验。只能当以后 A 股研究的线索。
      </p>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改，不建前推</strong>。两个候选都「不通过」，也都「不是新证据」：它们和现行的趋势 / 波动信号做的是同一件事，只是更晚。</li>
        <li><strong>月末执行对组合保险不利</strong>：文献认为组合保险偏好每日调仓；这里没有检验日度版本（之前按日执行宏观攻守反而更差）。</li>
        <li><strong>1987 年 10 月单月股灾任何月度规则都来不及</strong>，事先已写明；C2 在其他危机里也没有少跌 3 个百分点以上，结论不只是 1987 年造成的。</li>
        <li>美国 1973–2026 数据反复用过，即使通过也只能判「历史未证伪」；同一方法的参数变体 2027-02-28 前不再预注册。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/drawdown-control-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationN} 个数字，与主实现一致（最大差 {data.replicationMaxDiff}）。
        数据：Kenneth R. French Data Library；Yahoo Finance 标普日收盘；中证指数公司；全国银行间同业拆借中心。
      </p>
    </article>
  )
}
