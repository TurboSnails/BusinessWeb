import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/ah-rotation.json'

/** L-100 A / H 股同股不同价的轮动（进攻型）。数字来自 docs/research/ah-rotation-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number | null): string => (v === null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%`)
const pp = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(2)}`
const GATE_IDS = ['O1', 'O2', 'O3', 'O4', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const m1 = data.main.C1
const m2 = data.main.C2
const st = data.c1States
const [pre] = data.decay

interface Stat { cagr: number; mdd: number; sharpe: number }
const MAIN_ROWS: Array<{ key: string; label: string; window: string[]; s: Stat }> = [
  { key: 'C1', label: 'C1 看整体溢价：溢价处在 2006 年以来最高的三成时持 H 篮子、最低的三成时持 A 篮子、中间各半', window: m1.window, s: m1.C },
  { key: 'C1A', label: '　一直持有 A 篮子', window: m1.window, s: m1.A },
  { key: 'C1H', label: '　一直持有 H 篮子', window: m1.window, s: m1.H },
  { key: 'C1M', label: '　A、H 各半', window: m1.window, s: m1.M },
  { key: 'C2', label: 'C2 逐家公司挑便宜的一类：一直持有恒生 AH 精明指数（2013-07 发布后）', window: m2.window, s: m2.C },
  { key: 'C2A', label: '　一直持有 A 篮子', window: m2.window, s: m2.A },
  { key: 'C2H', label: '　一直持有 H 篮子', window: m2.window, s: m2.H },
  { key: 'C2M', label: '　A、H 各半', window: m2.window, s: m2.M },
]

export default function AhRotationStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-ah-rotation" aria-labelledby="lab-ah-rotation-title" data-testid="lab-ah-rotation">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict}
      </p>
      <h3 id="lab-ah-rotation-title">A 股、H 股同股不同价：哪边便宜买哪边，能不能多赚？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-ah-rotation-answer">
        <p className="ss-cover__summary">
          <strong>方向对，但多得太少，两个写法都不通过。</strong>
          同一批在 A 股和香港都上市的公司，按整体溢价在两边篮子之间切换（C1），{m1.window[0]} 至 {m1.window[1]} 年化 {pct(m1.C.cagr)}，
          而两篮中较好的 H 篮子 {pct(m1.H.cagr)}、A 篮子 {pct(m1.A.cagr)}，只多约 1 个百分点（门槛要 2 个）。
          逐家公司挑便宜一类的恒生 AH 精明指数（C2），发布后年化 {pct(m2.C.cagr)}，对 A 篮子 {pct(m2.A.cagr)}，只多 0.6 个百分点；
          而它在发布前的回溯段年化 {pct(pre.C2.cagr)}、比 A 篮子多 7 个多百分点——一公开就缩水了。
          两个写法都是进攻型（始终满仓股票），回撤与对照差不多，夏普略高，但多赚的部分主要靠 2014 年一年，安慰剂检验也不显著。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：同一家公司的 A 股和 H 股拿同一份利润、同一份分红，A 股通常贵 20%–50%（恒生 AH 股溢价指数现在约 {data.hsahpNow.toFixed(0)}）。
        文献发现 A 股投机越旺溢价越高（Mei、Scheinkman、Xiong 2009），价差会慢慢回复（Cai 等 2011），个股层面高溢价的 A 股之后跑输（万谍、何奕扬 2024）。
        这和以前的港股择时（L-083 用溢价决定港股仓位）不同：这次<strong>永远满仓股票，只在同一批公司的两种股票之间挑便宜的</strong>，赚的就是溢价本身的变化。
        <strong>怎么测</strong>：以人民币计；A 篮子用恒生 AH 股 A 指数、H 篮子用 AH 股 H 指数（港元换人民币），都补上股息（便宜一边股息率更高）；
        对照从严，取「一直持有两篮中较好的那个」。预注册在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">两个确认候选与对照</h4>
      <TableWrap label="确认候选与对照对比">
        <table className="cs-table" data-testid="lab-ah-rotation-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">时段</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.window[0]} 至 {r.window[1]}</td>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：C1 从 2008 年开始，一开头就是金融危机，所以几条线的回撤都在六成上下，这是两地共同的，不是规则造成的。
        C1 多出来的钱全部来自持 A 股的 {st.aMonths} 个月（平均每月多 {st.aExcess.toFixed(2)}%），几乎都在 2009–2014 年沪港通开通前；
        2015 年以后溢价一直在高位，C1 有 {st.post2015H.toFixed(0)}% 的月份全持 H、其余各半，一个月都没回到 A 股，实际上变成了「主要押 H 股」。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-ah-rotation-gates">
          <thead>
            <tr>
              <th scope="col">门槛（进攻型）</th>
              <th scope="col">C1 整体溢价轮动</th>
              <th scope="col">C2 AH 精明指数</th>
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

      <h4 className="ss-h3">最近还有效吗</h4>
      <TableWrap label="近期分段年化">
        <table className="cs-table" data-testid="lab-ah-rotation-recent">
          <thead>
            <tr>
              <th scope="col">起点（至 2026-10）</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">A 篮子</th>
              <th scope="col" className="num">H 篮子</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.C1)}</td>
                <td className="num">{pct(r.C2)}</td>
                <td className="num">{pct(r.A)}</td>
                <td className="num">{pct(r.H)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">方向还在（都比两篮略好），但幅度都不到 1 个百分点；2020、2023 年起样本太短，只报告、不单独判。</p>

      <h4 className="ss-h3">逐段看：沪港通前后、股灾、港股暴跌</h4>
      <TableWrap label="分段累计收益">
        <table className="cs-table" data-testid="lab-ah-rotation-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">A 篮子</th>
              <th scope="col" className="num">H 篮子</th>
              <th scope="col" className="num">各半</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct1(s.A)}</td>
                <td className="num">{pct1(s.H)}</td>
                <td className="num">{pct1(s.M)}</td>
                <td className="num">{pct1(s.C1)}</td>
                <td className="num">{pct1(s.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>2015 年股灾里躲到 H 股没用</strong>：溢价高、C1 全持 H，可 H 篮子比 A 篮子跌得还多。「A 股贵所以会跌更多」这次不成立。</li>
        <li><strong>2021–2023 港股暴跌</strong>：AH 公司的 H 股以银行、能源为主，两篮跌幅差不多，和恒指里的科技股不是一回事。</li>
        <li><strong>2008 年躲对了一部分</strong>：2007 年底溢价在历史最高位，C1 持 H，H 篮子比 A 篮子少跌 14 个百分点。</li>
      </ul>

      <h4 className="ss-h3">精明指数：发布前后</h4>
      <TableWrap label="发布前后对比">
        <table className="cs-table" data-testid="lab-ah-rotation-decay">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">精明指数</th>
              <th scope="col" className="num">A 篮子</th>
              <th scope="col" className="num">H 篮子</th>
              <th scope="col" className="num">各半</th>
            </tr>
          </thead>
          <tbody>
            {data.decay.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.C2.cagr)}</td>
                <td className="num">{pct(r.A.cagr)}</td>
                <td className="num">{pct(r.H.cagr)}</td>
                <td className="num">{pct(r.M.cagr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        指数公司回溯的数字非常漂亮，发布之后优势只剩一点。同类的上证 50AH 优选（{data.x10.window}，只有价格指数）年化 {pct(data.x10.smart)}，对上证 50 {pct(data.x10.sse50)}，方向一致、幅度也小。
      </p>

      <h4 className="ss-h3">股息怎么算会不会改变结论</h4>
      <TableWrap label="股息代理敏感性">
        <table className="cs-table" data-testid="lab-ah-rotation-dividend">
          <thead>
            <tr>
              <th scope="col">股息口径</th>
              <th scope="col" className="num">C1 比 H 篮子多（个百分点）</th>
              <th scope="col" className="num">C2 比 A 篮子多（个百分点）</th>
            </tr>
          </thead>
          <tbody>
            {data.dividend.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{pp(r.C1)}</td>
                <td className="num">{pp(r.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">怎么换都不到 2 个百分点，结论不变；C2 那一点优势还很脆弱，不算股息或 H 股股息扣 20% 税后就变成落后。</p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-ah-rotation-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">时段</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">同期较好的一篮</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.window}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.bestBasket)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>「中位二分」最好看，但它是看过结果后才会注意到的格子，同样靠 2014 年；要用只能另写预注册、只看前推。</li>
        <li>跟着溢价中枢走的写法（滚动 5 年分位、z 分数）只比较好的一篮多 0.1–0.3 个百分点；追强明显更差——这对篮子更像均值回复。</li>
        <li>把篮子换成沪深 300 / 恒生国企后结果完全不同：必须用同一批公司，普通的「港股对 A 股」会变成另一个问题。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不通过，不建前推</strong>。同一数据上换切点、换窗口的变体 2027-02-28 前不做确认检验。</li>
        <li><strong>口径</strong>：篮子与股息都是代理（股息用上证 50 股息率按精明指数月报的总收益校准，H 股再按溢价放大）；A、H 两篮相对表现与溢价变化的相关 {data.sanityCorr}，代理大体可靠。换一整篮扣 0.30%，精明指数每年扣 0.30%。</li>
        <li>东方财富的恒生系列 2014-12-19 至 2015-01-06 缺数据，2014 年 12 月末值用上证 50 / 恒生国企同期涨跌补上。取数时看过各指数起止点位，即便通过最高也只能判「历史未证伪」。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/ah-rotation-2026-11-30/（LITERATURE、IDEAS、SPEC、CLARIFY-1、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：东方财富（恒生 AH 股 A / H / A+H 指数、AH 精明指数、AH 股溢价指数、恒生国企、2828）；中证指数官网（上证 50、沪深 300 全收益与价格、上证 50AH 优选、沪港 AH 溢价、沪港精明）；恒生指数公司月报与编制指引；美联储 FRED（汇率、中国银行间利率）。
      </p>
    </article>
  )
}
