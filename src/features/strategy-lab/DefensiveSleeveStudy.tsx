import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/defensive-sleeve.json'

/** L-085 非股票部分按股债相关性 / 通胀状态选防守资产。数字来自 docs/research/defensive-sleeve-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number | null): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`)
const cumPct = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const { C1, C2, R2, E1, B, H } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const ex = (id: string) => data.explore.find(r => r.id === id)!
const x2 = ex('X2')
const x3a = ex('X3a')
const x4 = ex('X4')
const ep = (from: string, label?: string) => data.episodes.find(e => e.from === from && (!label || e.label === label))!
const e2022 = ep('2021-12', '2022 全年')
const e2008 = ep('2007-10')
const e1987 = ep('1987-08')
const sC1 = data.states.C1

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 看股债相关：国债在对冲就放国债，否则一半管理期货一半黄金', s: C1 },
  { key: 'C2', label: 'C2 看通胀：CPI 同比 ≤ 3% 放国债，否则一半管理期货一半黄金', s: C2 },
  { key: 'R2', label: '参照：谷底回补 + 管理期货补位（L-078 R2）', s: R2 },
  { key: 'E1', label: '参照：现行 + 最多 15% 管理期货（L-055 E1）', s: E1 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，非股票部分全放现金）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]
const ASSETS = [
  { key: 'BONDF', label: '5 年期国债' },
  { key: 'MF', label: '管理期货' },
  { key: 'GOLDF', label: '黄金' },
  { key: 'CASH', label: '现金（国库券）' },
  { key: 'MKT', label: '大盘' },
] as const

export default function DefensiveSleeveStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-defensive-sleeve" aria-labelledby="lab-defensive-sleeve-title" data-testid="lab-defensive-sleeve">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 两个候选都是进攻型 · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-defensive-sleeve-title">非股票部分放什么：按股债相关性或通胀选国债、黄金、管理期货</h3>

      <div className="ss-cover lab-answer" data-testid="lab-defensive-sleeve-answer">
        <p className="ss-cover__summary">
          <strong>没有能确认的更好写法；「按状态挑防守资产」本身没有帮上忙。</strong>
          现行综合策略不借钱时，没放股票的部分全是现金。这次试了两种按状态换资产的规则：看股债相关（C1）和看通胀（C2），国债还在对冲股票、或通胀不高时放 5 年期国债，否则放一半管理期货、一半黄金。
          {data.window.start} 至 {data.window.end}，C1 年化 {pct(C1.cagr)}、C2 {pct(C2.cagr)}，现行 {pct(B.cagr)}；最大回撤都是 {pct(C1.mdd)}，比现行（{pct(B.mdd)}）略浅。
          但都没达到「年化至少多 1 个百分点」，判「{data.gates.C1.verdict}」。更关键的是：把状态随机挪到别的年份，年化中位数（{pct(data.gates.C1.placeboMedian)}）反而比 C1 高；
          与 C1 平均比例相同、但不择时的固定混合有 {pct(x3a.cagr)}。好处来自「不全放现金」，不是来自「看准状态」。
          「回撤明显更浅」的防守型在股票比例不变时做不到：1987、2020 年两次急跌时非股票部分只有 0–30%，换什么都救不回 3 个百分点。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：文献（Ilmanen 2003；Campbell、Sunderam、Viceira 2017；Molenaar 等 2024）说国债只在股债负相关、通胀低的年代才是好的对冲；
        通胀年代趋势跟踪（管理期货）最可靠（Neville 等 2021；Hurst、Ooi、Pedersen 2017），黄金的证据较弱（Baur、Lucey 2010；Erb、Harvey 2013）。
        于是事先写定两条规则：股票比例照现行 v2.2 不变，只换非股票部分；状态用上个月就能知道的数（过去 36 个月股债相关的正负、晚一个月公布的 CPI 同比是否高于 3%）。
        门槛按「进攻型」：年化至少比现行多 1 个百分点、回撤不比现行深超过 3 个百分点、夏普不低于现行，另加五项稳健性。预注册在算任何组合收益之前提交。
      </p>

      <h4 className="ss-h3">两个确认候选与参照</h4>
      <TableWrap label="确认候选与现行、参照、持有标普对比">
        <table className="cs-table" data-testid="lab-defensive-sleeve-main">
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
                <td className="num">{pct(r.s.mdd)}（{r.s.ddTrough.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.s.pre2010)}</td>
                <td className="num">{pct(r.s.post2010)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <TableWrap label="逐条门槛（进攻型）">
        <table className="cs-table" data-testid="lab-defensive-sleeve-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 看股债相关</th>
              <th scope="col">C2 看通胀</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('C1', id)
              const b = gateRow('C2', id)
              return (
                <tr key={id}>
                  <th scope="row">{a.label}</th>
                  <td>{`${a.pass ? '过' : '不过'}：${a.text}`}</td>
                  <td>{`${b.pass ? '过' : '不过'}：${b.text}`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">为什么「看状态」没用</h4>
      <TableWrap label="C1 两种状态下各资产的年化">
        <table className="cs-table" data-testid="lab-defensive-sleeve-states">
          <thead>
            <tr>
              <th scope="col">资产（扣费后）</th>
              <th scope="col" className="num">国债在对冲（股债负相关，{sC1.byState.bond.months} 个月）</th>
              <th scope="col" className="num">国债不对冲（正相关，{sC1.byState.real.months} 个月）</th>
            </tr>
          </thead>
          <tbody>
            {ASSETS.map(a => (
              <tr key={a.key}>
                <th scope="row">{a.label}</th>
                <td className="num">{pct(sC1.byState.bond[a.key])}</td>
                <td className="num">{pct(sC1.byState.real[a.key])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>国债确实在负相关年代对冲了股票</strong>（与大盘相关 {sC1.byState.bond.bondCorr}），文献的方向没错；但同一段时间（主要是 2000–2022 年）管理期货和黄金赚得多得多，持有国债的「对冲代价」大于它的好处。</li>
        <li><strong>状态识别慢</strong>：36 个月相关在 2022 年还没转正，C1 在国债最差的一年仍全放国债，2022 年 {cumPct(e2022.C1)}，现行 {cumPct(e2022.B)}；看通胀的 C2 在 2021 年年中就换走了，同年 {cumPct(e2022.C2)}。</li>
        <li><strong>长熊市里确实更抗跌</strong>：2007–09 年 C1 {cumPct(e2008.C1)}、C2 {cumPct(e2008.C2)}，现行 {cumPct(e2008.B)}。但最大回撤由 1987 年股灾决定（C1 {cumPct(e1987.C1)}、现行 {cumPct(e1987.B)}），那时非股票部分太小。</li>
        <li>利率上行的月份（约占 {data.risingRate.share}%），C1 对现行每年 {pts(data.risingRate.C1)} 个百分点，C2 {pts(data.risingRate.C2)}：看通胀比看相关更能躲开利率上行。</li>
      </ul>

      <h4 className="ss-h3">几次大跌</h4>
      <TableWrap label="现行回撤段与 2022 年的累计收益">
        <table className="cs-table" data-testid="lab-defensive-sleeve-episodes">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">L-078 R2</th>
            </tr>
          </thead>
          <tbody>
            {data.episodes.map(e => (
              <tr key={`${e.from}-${e.label}`}>
                <th scope="row">{e.label}（{e.from} 至 {e.to}）</th>
                <td className="num">{cumPct(e.H)}</td>
                <td className="num">{cumPct(e.B)}</td>
                <td className="num">{cumPct(e.C1)}</td>
                <td className="num">{cumPct(e.C2)}</td>
                <td className="num">{cumPct(e.R2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-defensive-sleeve-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">对现行（百分点）</th>
              <th scope="col" className="num">回撤差</th>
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
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-defensive-sleeve-x2">
          <strong>看起来最好的是不择时</strong>：一直放一半管理期货一半黄金（X2）{pct(x2.cagr)} / {pct(x2.mdd)}，静态三等分（X10）也高过两个候选。
          但这只是「1987–2026 年管理期货和黄金赚得多」的事后结果，和 L-077 的「现金全部放管理期货」是近亲，不能升级为结论。
        </li>
        <li>最贴近文献的写法——国债不对冲时放现金（X4）——只多 {pts(x4.dB)} 个百分点。</li>
        <li>TIPS（2004 年起才有可交易的 ETF）：同一时段一直放 TIPS 或代替黄金 / 管理期货都没比 C1（{pct(data.x12.C1)}）更好，现行 {pct(data.x12.B)}。</li>
        <li>1975–2026 年长窗口、不用管理期货（X13），年化只比现行多 {pts(ex('X13').dB)} 个百分点，还不如一直放国债（{pct(data.x13.X1)} 对现行 {pct(data.x13.B)}）。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改</strong>。两个候选都「不通过」；非股票部分继续放现金，L-078 R2（最多 15% 管理期货 + 谷底回补）仍是这类写法里唯一历史未证伪的。</li>
        <li><strong>状态切换太少</strong>：36 个月股债相关在 1987–2026 年基本只有三段（正、负、正），时点检验的功效本来就低；但 p 接近 1，说明不是「功效不足」，而是看状态确实没帮忙。</li>
        <li><strong>口径</strong>：月末收益；国债是按收益率合成的 5 年期总收益（扣 0.15%/年），黄金是现货（扣 0.40%/年），管理期货是 AQR 因子模拟（扣 1.5%/年，只到 2026-05）。数据都已被之前的研究看过，最高只能判「历史未证伪」。</li>
      </ul>
      <p className="ss-p">
        文献、诊断、预注册、逐条门槛和探索明细见 docs/research/defensive-sleeve-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationItems} 个数，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：AQR Capital Management, LLC.；Kenneth R. French Data Library；FRED；Bundesbank / LBMA；Yahoo Finance。
      </p>
    </article>
  )
}
