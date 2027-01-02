import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/hk-dividend.json'

/** L-098 港股高股息指数代替恒指（进攻型）。数字来自 docs/research/hk-dividend-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number | null): string => (v === null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%`)
const gap = (a: number, b: number): string => Math.abs(a - b).toFixed(2)
const { C1, H, C2, H2 } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const pub = data.publication
const rep = data.report

interface MainStat { cagr: number; mdd: number; sharpe: number; ddPeak: string; ddTrough: string; window: string[] }

const MAIN_ROWS: Array<{ key: string; label: string; s: MainStat }> = [
  { key: 'C1', label: 'C1 一直持有中证港股通高股息（含息，每年扣 0.60% 费用）', s: C1 },
  { key: 'H', label: '对照：持有恒生指数（含息）', s: H },
  { key: 'C2', label: 'C2 一直持有 3110 恒生高股息率 ETF（真实成交价 + 分红）', s: C2 },
  { key: 'H2', label: '对照：持有盈富基金 2800（真实成交价 + 分红）', s: H2 },
]

export default function HkDividendStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-hk-dividend" aria-labelledby="lab-hk-dividend-title" data-testid="lab-hk-dividend">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不进综合策略
      </p>
      <h3 id="lab-hk-dividend-title">港股高股息代替恒指：一直拿高股息指数，能不能比恒指多赚？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-hk-dividend-answer">
        <p className="ss-cover__summary">
          <strong>过去 12 年能，而且多得不少；但多出来的钱主要来自 2021–2023 年恒指里的科技、内房大跌，不是高股息「更安全」。</strong>
          {C1.window[0]} 至 {C1.window[1]}，中证港股通高股息（扣费后）年化 {pct(C1.cagr)}，恒指含息只有 {pct(H.cagr)}；最大回撤 {pct(C1.mdd)} 对 {pct(H.mdd)}。
          能真实买到的 3110 恒生高股息率 ETF 年化 {pct(C2.cagr)}，盈富基金 {pct(H2.cagr)}，回撤 {pct(C2.mdd)} 对 {pct(H2.mdd)}。
          按事先写定的「进攻型」门槛（年化多 2 个百分点、回撤不深超过 3 个百分点、夏普不更低，再加两半、推迟取样、去掉最好一年、成本翻倍、2015 年起等稳健性），两个写法全部通过，等级「历史未证伪」。
          不过方向早已是公开常识、数据也看过，这不是样本外证明。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：港股通高股息是这几年最热的主题之一，站内港股「质量与合理价格」「逆向」几乎空白；旧的港股研究都是择时（L-058、L-083），靠少拿股票来少跌，结果少赚太多。这次不择时，只换持有的东西。
        文献上，价值（便宜）股在全球多数市场长期多赚（Fama-French 1998、Asness 等 2013），香港也有股息率效应的证据（Nguyen-Lemmon 2015），但都说这是「承担风险的补偿」，不承诺少跌，所以事先按「进攻型」判。
        <strong>怎么测</strong>：月末收盘，一直持有，不择时；中证指数在 2016-11-25 发布、之前是回溯，恒生高股息率在 2012-12-10 发布，3110 ETF 的交易记录全部在指数发布之后。冻结前已知高股息跑赢恒指的方向并看过起止点位，只能作为历史证据。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与对照对比">
        <table className="cs-table" data-testid="lab-hk-dividend-main">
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
                <td>{r.s.window[0]} 至 {r.s.window[1]}</td>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddPeak.slice(0, 4)}–{r.s.ddTrough.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：四条线的最大回撤都在 2018 年 1 月到 2022 年 10 月这同一段长熊里。高股息少跌约 {gap(C1.mdd, H.mdd)} / {gap(C2.mdd, H2.mdd)} 个百分点，是因为那次下跌主要是科技、内房、消费股的估值下杀，高股息（银行、能源、电信、公用事业、香港地产）不在其中。
        大盘上涨的月份高股息跟涨约 {rep.beta.C1.up}%，下跌的月份只跟跌约 {rep.beta.C1.down}%（C1）。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-hk-dividend-gates">
          <thead>
            <tr>
              <th scope="col">门槛（进攻型）</th>
              <th scope="col">C1 中证港股通高股息</th>
              <th scope="col">C2 3110 ETF</th>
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
      <p className="ss-p">
        最吃紧的一条：3110 ETF 前半段（2014-05 至 2020-07）年化只比盈富多 0.09 个百分点，几乎打平。也就是说，没有碰上 2021 年以后那种「恒指成分暴跌」的环境时，高股息和恒指差不多。
      </p>

      <h4 className="ss-h3">最近还有效吗</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-hk-dividend-recent">
          <thead>
            <tr>
              <th scope="col">起点（至 2026-10）</th>
              <th scope="col" className="num">C1 高股息</th>
              <th scope="col" className="num">恒指</th>
              <th scope="col" className="num">C2 3110</th>
              <th scope="col" className="num">盈富</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(data.recent.C1).map(([lab, a]) => {
              const b = data.recent.C2[lab as keyof typeof data.recent.C2]
              return (
                <tr key={lab}>
                  <th scope="row">{lab}</th>
                  <td className="num">{pct(a.C)} / {pct(a.cMdd)}</td>
                  <td className="num">{pct(a.B)} / {pct(a.bMdd)}</td>
                  <td className="num">{pct(b.C)} / {pct(b.cMdd)}</td>
                  <td className="num">{pct(b.B)} / {pct(b.bMdd)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">每格是「年化 / 该段最大回撤」。2020、2023 年起样本太短，只报告、不单独判。</p>

      <h4 className="ss-h3">逐段看：什么时候赢、什么时候输</h4>
      <TableWrap label="分段累计收益">
        <table className="cs-table" data-testid="lab-hk-dividend-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1 高股息</th>
              <th scope="col" className="num">恒指</th>
              <th scope="col" className="num">C2 3110</th>
              <th scope="col" className="num">盈富</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">2008 年（只有恒生高股息率价格指数，不含息）</th>
              <td className="num" colSpan={2}>高股息 {pct1(pub.y2008.C)}，恒指 {pct1(pub.y2008.B)}</td>
              <td className="num" colSpan={2}>—</td>
            </tr>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct1(s.C1)}</td>
                <td className="num">{pct1(s.H)}</td>
                <td className="num">{pct1(s.C2)}</td>
                <td className="num">{pct1(s.H2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>高股息不是防守资产</strong>：2008 年金融危机跌得和恒指一样（约五成）；2018 年中证版跌得比恒指还多。</li>
        <li><strong>科技领涨的年份会落后</strong>：2020 年、2025 年高股息明显跑输恒指；2017 年中证版大涨八成，最可能来自少数高股息内房股（30 只股票、按股息率加权，集中度高）。</li>
        <li><strong>赢在 2021–2023</strong>：那三年恒指年年下跌，高股息基本持平或小涨。</li>
      </ul>

      <h4 className="ss-h3">指数发布前后分开看</h4>
      <ul className="ss-list" data-testid="lab-hk-dividend-publication">
        <li>中证港股通高股息：发布前回溯（{pub.c1Pre.from} 至 {pub.c1Pre.to}）年化 {pct(pub.c1Pre.C)} 对恒指 {pct(pub.c1Pre.B)}；发布后（{pub.c1Post.from} 至 {pub.c1Post.to}）{pct(pub.c1Post.C)} 对 {pct(pub.c1Post.B)}。</li>
        <li>恒生高股息率（只有价格指数，偏向不利于高股息）：发布前 {pct(pub.hshdyiPre.C)} 对恒指价格 {pct(pub.hshdyiPre.B)}；发布后 {pct(pub.hshdyiPost.C)} 对 {pct(pub.hshdyiPost.B)}。恒生月报的总收益锚点：2007-06 至 2026-10 年化 {pct(pub.anchor.tri)}，同期恒指含息约 {pct(pub.anchor.hsi)}。</li>
        <li>发布后反而更好，但正好碰上 2018–2024 年恒指长熊，不能说明高股息的优势在变大。</li>
      </ul>

      <h4 className="ss-h3">补充核对（不参与判定）</h4>
      <ul className="ss-list" data-testid="lab-hk-dividend-report">
        <li>股息税：内地个人经港股通按 20% 扣股息税后，C1 仍比恒指年化多 {rep.tax['0.2'].dAnn.toFixed(2)} 个百分点（扣 10% 时 {rep.tax['0.1'].dAnn.toFixed(2)}）。</li>
        <li>每天收盘看，最深回撤 C1 {pct(rep.dailyMdd.C1)}、恒指 {pct(rep.dailyMdd.H)}。</li>
        <li>任意连续 3 年（{rep.rolling36.n} 个窗口）里，高股息跑赢恒指的占 {rep.rolling36.sharePos}%，最差落后 {Math.abs(rep.rolling36.min).toFixed(2)} 个百分点/年。</li>
        <li>与港元拆息变化的相关只有 {rep.hiborCorr}，这段时间看不出利率敏感性。</li>
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-hk-dividend-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">时段</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">同期恒指</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.window}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.hCagr)} / {pct(r.hMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>高股息加 10 个月均线：回撤更浅，但比一直持有少赚约 3.7 个百分点/年，和恒指上做趋势择时（L-083）同一形态。它与 L-083 是同一条规则，冷却期内只能当探索。</li>
        <li>换成「高息精选」版本，年化少了近 6 个百分点：同叫「高股息」，编制方法不同结果差很多。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>按规则放「通过检验」，不进综合策略</strong>（港股不在综合策略范围内）。要不要建前推记录（例如 3110 对盈富，2026-12 起，满 3 年看一次）由用户决定。</li>
        <li><strong>方向是公开常识</strong>：2021–2025 年港股高股息跑赢人尽皆知，所以最高只能判「历史未证伪」。多出来的收益可能部分是南下资金与「中特估」带来的一次性重估，文献里热门策略推广后常会衰减。</li>
        <li><strong>口径</strong>：只有约 12 年含息数据；C1 是指数扣固定费用，没算真实跟踪误差；3110 早期成交稀少，2019 年可能缺一次分红记录（若缺则低估了 C2）；恒指对照不扣费。</li>
        <li>同数据上的变体（换指数、半仓、加趋势）2027-02-28 前不做确认检验。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/hk-dividend-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数官网（港股通高股息全收益 / 价格、高息精选）；东方财富（恒生高股息率指数、3110、盈富基金）；Yahoo Finance（恒生指数、ETF 核对）；恒生指数公司月报；香港金融管理局。
      </p>
    </article>
  )
}
