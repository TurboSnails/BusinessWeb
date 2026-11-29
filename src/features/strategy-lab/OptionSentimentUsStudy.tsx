import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/option-sentiment-us.json'

/** L-080 期权市场读数（方差风险溢价、期限结构、SKEW）。数字来自 docs/research/option-sentiment-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number | null): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`)
const sgn1 = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const { C1, C2, B, H } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const x8 = data.explore.find(r => r.id === 'X8')!
const x12 = data.explore.find(r => r.id === 'X12')!
const x7 = data.explore.find(r => r.id === 'X7')!
const x10 = data.explore.find(r => r.id === 'X10')!
const crisis2022 = data.crises.find(c => c.label.startsWith('2021-12'))!
const regPre = data.regressions.find(r => r.key === 'VRP-pre')!
const regPost = data.regressions.find(r => r.key === 'VRP-post')!

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 期权风险补偿高时补满股票（3 个月）', s: C1 },
  { key: 'C2', label: 'C2 C1 + 补偿为负时降到五成', s: C2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]

export default function OptionSentimentUsStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-option-sentiment-us" aria-labelledby="lab-option-sentiment-us-title" data-testid="lab-option-sentiment-us">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-option-sentiment-us-title">期权市场读数当仓位信号：方差风险溢价、VIX 期限结构、SKEW（美股，不借钱）</h3>

      <div className="ss-cover lab-answer" data-testid="lab-option-sentiment-us-answer">
        <p className="ss-cover__summary">
          <strong>没有能确认的改法，两个写法都不通过。</strong>「方差风险溢价」是期权价格隐含的波动减去实际波动，学术上被认为是投资者要的风险补偿，补偿高时之后一个季度往往涨得多。
          C1 在补偿处于历史高位时把空着的现金补满到 100% 股票、持有 3 个月：{data.window.start} 至 {data.window.end} 年化 {pct(C1.cagr)}，现行 {pct(B.cagr)}，持有标普 {pct(H.cagr)}，
          年化确实多 {pts(C1.cagr - B.cagr)} 个百分点；但最大回撤 {pct(C1.mdd)}，比现行（{pct(B.mdd)}）深 {(B.mdd - C1.mdd).toFixed(2)} 个百分点，超过事先定的 3 个百分点容差。
          问题出在 2022 年这种慢慢跌的熊市：期权一直很贵，规则就一直加仓，那段 C1 跌 {pct(crisis2022.C1)}，现行只跌 {pct(crisis2022.B)}。
          C2 再加「补偿为负时降仓」，年化 {pct(C2.cagr)}、回撤 {pct(C2.mdd)}，更差。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：研究地图里期权情绪一直标着「还没做」。先读文献：方差风险溢价（Bollerslev、Tauchen、Zhou 2009 等）证据最强，方向是「补偿高 → 加仓」，是进攻型信号；
        VIX 期限结构的证据多是对波动率产品本身、而且只有 2007 年底以来的数据；CBOE SKEW 没有可靠研究支持它预测大盘。所以只拿方差风险溢价做两个事先选定的确认候选，按「进攻型」门槛判
        （年化至少多 1 个百分点、回撤不深超过 3 个百分点、夏普不低于现行，再加五项稳健性），期限结构和 SKEW 只作探索。预注册在算任何收益之前提交。
        C1 在主窗口里补满 {data.refill.months} 个月（{data.refill.runs} 段），这些月份现行平均只有 {Math.round(data.refill.avgW * 100)}% 股票。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-option-sentiment-us-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票</th>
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
                <td className="num">{Math.round(r.s.avgEquity * 100)}%</td>
                <td className="num">{pct(r.s.post2010)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        和「同样平均仓位一直持有」（{Math.round(data.const.C1.avgEquity * 100)}% 股票：年化 {pct(data.const.C1.cagr)}、回撤 {pct(data.const.C1.mdd)}）比，C1 多出的收益来自加仓的时点，不是平均仓位更高；
        把信号随机平移 417 次，只有极少数比实际好（p {data.gates.C1.placeboP.toFixed(3)}）。时点有信息，但它只会加仓，危机里不帮忙。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-option-sentiment-us-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 补满</th>
              <th scope="col">C2 双向</th>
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

      <h4 className="ss-h3">危机里的表现</h4>
      <TableWrap label="危机段累计收益">
        <table className="cs-table" data-testid="lab-option-sentiment-us-crises">
          <thead>
            <tr>
              <th scope="col">大盘下跌段</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.crises.map(c => (
              <tr key={c.label}>
                <th scope="row">{c.label}</th>
                <td className="num">{sgn1(c.H)}</td>
                <td className="num">{sgn1(c.B)}</td>
                <td className="num">{sgn1(c.C1)}</td>
                <td className="num">{sgn1(c.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">读数本身还有没有预测力</h4>
      <TableWrap label="读数对之后 3 个月大盘的预测">
        <table className="cs-table" data-testid="lab-option-sentiment-us-reg">
          <thead>
            <tr>
              <th scope="col">读数与区间</th>
              <th scope="col" className="num">月数</th>
              <th scope="col" className="num">t 值</th>
              <th scope="col" className="num">读数高一个标准差，之后 3 个月多涨</th>
            </tr>
          </thead>
          <tbody>
            {data.regressions.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.n}</td>
                <td className="num">{r.t.toFixed(2)}</td>
                <td className="num">{pts(r.perSd)} 个百分点</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        用日收盘算的方差风险溢价在原论文的样本里复现了结论（t {regPre.t.toFixed(2)}），论文发表后的 2008–2026 年基本消失（t {regPost.t.toFixed(2)}），这正是「发表后衰减」。
        组合层面后半段仍有好处，主要来自 2009 年和 2020 年两次 V 形反弹时补满了股票。SKEW 和期限结构对之后 3 个月大盘都没有预测力（t 值接近 0）。
      </p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-option-sentiment-us-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">区间</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">对现行（百分点）</th>
              <th scope="col" className="num">回撤差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.window[0].slice(0, 4)}–{r.window[1].slice(0, 4)}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pts(r.dB)}</td>
                <td className="num">{pts(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>补满的各种变体（阈值、持有期、算法）回撤都超限；只有加上「标普还站在十个月均线上」的 X8 回撤在容差内（{pct(x8.mdd)}），但年化只多 {pts(x8.dB)} 个百分点，而且这条是上一轮看过 2002 年后加的。</li>
        <li>换成 1986 年起的旧版波动指数（X7）回撤 {pct(x7.mdd)}：2000–2002 年科网熊市里几乎每个月都在补满。慢熊市是这个读数的死穴。</li>
        <li data-testid="lab-option-sentiment-us-x12">
          <strong>值得留意的一格</strong>：VIX 高于三个月 VIX 时（期限结构倒挂）下个月降到五成（X12），2008 年后回撤 {pct(x12.mdd)}，现行同期 {pct(x12.mdd - x12.dMdd)}，年化还多 {pts(x12.dB)}。
          但好处几乎全来自 2020 年 2、3 月一次；{data.x12.cuts} 次倒挂里只有 {data.x12.bindingCuts} 次真的压低了仓位，随机平移 p {data.x12.placeboP.toFixed(2)}。只有一次事件、19 年数据，只能当以后前推观察的线索。
        </li>
        <li>SKEW 按 CBOE 的本意（高了就降仓）年化少 {Math.abs(x10.dB).toFixed(2)} 个百分点，回撤几乎不变：它不是有用的恐慌指标。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改，不建前推</strong>。两个确认候选都卡在回撤这一条（还有成本翻倍）；不放宽门槛，同类写法在这份数据上冷却到 2027-02-28。</li>
        <li><strong>数据都看过</strong>：美国 1990–2026 年的大盘已被几十项研究用过；方差风险溢价是第一次算，但即使全过也只能判「历史未证伪」。</li>
        <li><strong>口径</strong>：实际波动用标普日收盘算（原论文用 5 分钟数据，作者说日数据结论偏弱）；月末收益看不到月内回撤；补满月有一半和上一轮（L-078）的谷底回补重合，证据不独立。</li>
      </ul>
      <p className="ss-p">
        文献、预注册、逐条门槛和探索明细见 docs/research/option-sentiment-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationN} 个数字，与主实现一致（最大差 {data.replicationMaxDiff}）。
        数据：Cboe（SKEW、VIX3M）；FRED（VIX、VXO、VXV、标普 500）；Kenneth R. French Data Library。
      </p>
    </article>
  )
}
