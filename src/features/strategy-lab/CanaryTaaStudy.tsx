import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/canary-taa.json'

/** L-089 「金丝雀」战术资产配置。数字来自 docs/research/canary-taa-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H } = data.main
const GATE_ROWS = data.gates.C1.map((r, i) => ({ c1: r, c2: data.gates.C2[i] }))
const s4 = data.standalone.find(r => r.id === 'S4')!
const s6 = data.standalone.find(r => r.id === 'S6')!
const x8 = data.explore.find(r => r.id === 'X8')!
const x4 = data.explore.find(r => r.id === 'X4')!
const sp = data.special
const postGap = data.standalone.map(r => ({ id: r.id, label: r.label, gap: r.post.cagr - r.post.H }))
const gapMin = postGap.reduce((a, b) => (b.gap > a.gap ? b : a))
const gapMax = postGap.reduce((a, b) => (b.gap < a.gap ? b : a))
const allLag = postGap.every(r => r.gap < 0)

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 金丝雀报警就减股票（防守型）', s: C1 },
  { key: 'C2', label: 'C2 金丝雀全绿就补满股票（进攻型）', s: C2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]
const SEG_ROWS = [
  { key: 'pre', label: `发表前（${data.prepost.pre[0]} 至 ${data.prepost.pre[1]}）` },
  { key: 'post', label: `发表后（${data.prepost.post[0]} 至 ${data.prepost.post[1]}，真正样本外）` },
  { key: 's2015', label: '2015 年起' },
  { key: 's2020', label: '2020 年起' },
  { key: 's2023', label: '2023 年起' },
] as const

export default function CanaryTaaStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-canary-taa" aria-labelledby="lab-canary-taa-title" data-testid="lab-canary-taa">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdicts.C1.verdict}、C2 {data.verdicts.C2.verdict} · 不改综合策略
      </p>
      <h3 id="lab-canary-taa-title">「金丝雀」战术资产配置：看新兴市场和债券的动量决定股票多少</h3>

      <div className="ss-cover lab-answer" data-testid="lab-canary-taa-answer">
        <p className="ss-cover__summary">
          <strong>没有比现行更好的写法。金丝雀确实能提前躲开大跌，但论文发表后它报警太多、代价太大。</strong>
          这套规则来自 Keller 与 Keuning 2018 年的论文（DAA）：每月底看新兴市场股票（VWO）和美国综合债（BND）近 1、3、6、12 个月的加权动量，
          一只转负就把股票砍一半、两只都转负就全砍，砍掉的部分换成短 / 中期国债或公司债。
          搬到现行综合策略上（C1），{data.window.start} 至 {data.window.end} 最大回撤从 {pct(B.mdd)} 降到 {pct(C1.mdd)}，但年化从 {pct(B.cagr)} 降到 {pct(C1.cagr)}，
          判「{data.verdicts.C1.verdict}」。关键在发表前后：发表前年化 {pct(C1.pre.cagr)} 对现行 {pct(B.pre.cagr)}，回撤浅得多；
          发表后年化只有 {pct(C1.post.cagr)}，现行 {pct(B.post.cagr)}、持有标普 {pct(H.post.cagr)}。
          反过来在金丝雀全绿时补满股票（C2），年化 {pct(C2.cagr)}，但 2000–2002 年回撤到 {pct(C2.mdd)}，也判「{data.verdicts.C2.verdict}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测它</strong>：这类规则的发表日期明确（VAA 2017、DAA 2018、BAA 2022、HAA 2023），发表之后到现在的表现就是真正的样本外。
        金丝雀的新意是「看别的资产报警」：不看要买的标普自己，而看对危机最敏感的新兴市场和对利率最敏感的债券。
        主窗口里金丝雀全绿 {data.canaryMonths['0']} 个月、一只报警 {data.canaryMonths['1']} 个月、两只都报警 {data.canaryMonths['2']} 个月，几乎一半时间在报警。
        规则照原文，不调参数；预注册在算任何组合之前单独提交。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-canary-taa-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票比例</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddTrough.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.avgEquity.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">发表前与发表后（年化 / 最大回撤）</h4>
      <TableWrap label="分段读数">
        <table className="cs-table" data-testid="lab-canary-taa-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1 减仓</th>
              <th scope="col" className="num">C2 补满</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">持有标普</th>
            </tr>
          </thead>
          <tbody>
            {SEG_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                {[C1, C2, B, H].map((s, i) => (
                  <td key={i} className="num">{pct(s[r.key].cagr)} / {pct(s[r.key].mdd)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：C1 的防守在每一次大跌里都有效（见下表），掉的是收益——2015 年以后金丝雀常在牛市里误报（新兴市场走弱、利率上行时债券走弱），砍掉的股票错过了上涨。
        C2 发表后每年比现行多约 {pts(C2.post.cagr - B.post.cagr)} 个百分点，回撤相同；它输在 2000–2002 年：熊市中途新兴市场几次反弹让金丝雀转绿，补满的股票接着下跌。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-canary-taa-gates">
          <thead>
            <tr>
              <th scope="col">C1 防守型</th>
              <th scope="col">结果</th>
              <th scope="col">C2 进攻型</th>
              <th scope="col">结果</th>
            </tr>
          </thead>
          <tbody>
            {GATE_ROWS.map(({ c1, c2 }) => (
              <tr key={c1.id}>
                <th scope="row">{c1.id} {c1.label}</th>
                <td>{c1.pass ? '过' : '不过'}：{c1.text}</td>
                <th scope="row">{c2.id} {c2.label}</th>
                <td>{c2.pass ? '过' : '不过'}：{c2.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        C1 未过：{data.verdicts.C1.failed.join('、')}；C2 未过：{data.verdicts.C2.failed.join('、')}。金丝雀的时点不是运气（C1 平移安慰剂 p {data.placebo.C1.p.toFixed(3)}），
        但「防守有效」和「划算」是两回事。
      </p>

      <h4 className="ss-h3">几次大跌</h4>
      <TableWrap label="大盘跌超 15% 的几段（累计收益）">
        <table className="cs-table" data-testid="lab-canary-taa-crisis">
          <thead>
            <tr>
              <th scope="col">大盘高点 → 谷底</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(r => (
              <tr key={r.peak}>
                <th scope="row">{r.peak} → {r.trough}</th>
                <td className="num">{pct(r.H)}</td>
                <td className="num">{pct(r.B)}</td>
                <td className="num">{pct(r.C1)}</td>
                <td className="num">{pct(r.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>2020 年 2–3 月：金丝雀 1 月底已报警（新兴市场先跌），C1 {pct(sp['2020-02~03'].C1)}，现行 {pct(sp['2020-02~03'].B)}——这是月度信号少见地赶上了急跌。</li>
        <li>2022 年：债券先转弱，C1 {pct(sp['2022'].C1)}，现行 {pct(sp['2022'].B)}，持有标普 {pct(sp['2022'].H)}。</li>
        <li>按金丝雀状态看下个月大盘：全绿时年化 {pct(data.state[0].mkt)}，一只报警 {pct(data.state[1].mkt)}，两只都报警 {pct(data.state[2].mkt)}——方向对，但一只报警的月份大盘仍涨，砍一半太多。</li>
      </ul>

      <h4 className="ss-h3">原文策略原样跑（探索，不能据此采用）</h4>
      <p className="ss-p">
        {data.standaloneWindow.start} 至 {data.standaloneWindow.end}，用 ETF（上市前用指数基金代理），单边成本 0.1%，对照持有 SPY。「发表后」从各自论文公开的下一个月算起。
      </p>
      <TableWrap label="原文策略发表前后">
        <table className="cs-table" data-testid="lab-canary-taa-standalone">
          <thead>
            <tr>
              <th scope="col">策略（公开）</th>
              <th scope="col" className="num">全段 年化 / 回撤</th>
              <th scope="col" className="num">发表后 年化 / 回撤</th>
              <th scope="col" className="num">同期持有 SPY</th>
              <th scope="col" className="num">2015 年起</th>
            </tr>
          </thead>
          <tbody>
            {data.standalone.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}（{r.published}）</th>
                <td className="num">{pct(r.full.cagr)} / {pct(r.full.mdd)}</td>
                <td className="num">{pct(r.post.cagr)} / {pct(r.post.mdd)}</td>
                <td className="num">{pct(r.post.H)} / {pct(r.post.Hmdd)}</td>
                <td className="num">{pct(r.s2015.cagr)} / {pct(r.s2015.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-canary-taa-decay"><strong>{data.standalone.length} 个原文策略发表后{allLag ? '全部' : '大多'}跑输持有 SPY</strong>，差距从 {gapMin.label} 的 {pts(gapMin.gap)} 到 {gapMax.label} 的 {pts(gapMax.gap)} 个百分点/年；发表前（本窗口里）大多数看起来回撤小、收益不输。这和学术界说的「发表后衰减」一致，也说明作者自报的 1970 年起数字不能当真。</li>
        <li>同期 SPY 本身很强（2015 年起年化 {pct(data.spy.s2015.cagr)}），任何经常离场的规则都难追上；这类规则真正的卖点是回撤，但除了发表后包含 2008 年的 GTAA5，发表后回撤也没比 SPY 浅多少（BAA-G4 {pct(s4.post.mdd)} 反而比 SPY {pct(s4.post.Hmdd)} 深）。</li>
        <li>HAA-Simple（TIP 作金丝雀、只在标普和国债间切换）2015 年起 {pct(s6.s2015.cagr)} / {pct(s6.s2015.mdd)}，SPY {pct(data.spy.s2015.cagr)} / {pct(data.spy.s2015.mdd)}，是唯一近期还像样的；但 HAA 是 2023 年看过 2022 年后才设计的。</li>
      </ul>

      <h4 className="ss-h3">叠加在现行上的其他金丝雀（探索）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-canary-taa-explore">
          <thead>
            <tr>
              <th scope="col">写法（起点）</th>
              <th scope="col" className="num">年化 / 回撤</th>
              <th scope="col" className="num">对照同窗口</th>
              <th scope="col" className="num">发表后年化（对照）</th>
              <th scope="col" className="num">2015 年起（对照）</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}（{r.start}）</th>
                <td className="num">{pct(r.cagr)} / {pct(r.mdd)}</td>
                <td className="num">{r.ref} {pct(r.refCagr)} / {pct(r.refMdd)}</td>
                <td className="num">{pct(r.postCagr)}（{pct(r.postRef)}）</td>
                <td className="num">{pct(r.s2015Cagr)} / {pct(r.s2015Mdd)}（{pct(r.s2015Ref)} / {pct(r.s2015RefMdd)}）</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li data-testid="lab-canary-taa-x8">最接近的一格是 X8（同样的金丝雀，动量改成 1/3/6/12 个月等权）：{pct(x8.cagr)} / {pct(x8.mdd)}，对现行 {pct(x8.refCagr)} / {pct(x8.refMdd)}。它是看过 C1 结果后的参数变体，只能当前推线索。</li>
        <li>HAA 的 TIP 金丝雀叠在现行上（X4）几乎不改回撤（{pct(x4.mdd)}），收益略高；BAA / VAA 那种「任一报警就全部离场」更狠，回撤到 −11%，年化少 1 个百分点。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改</strong>。两个候选都不通过；金丝雀能在 2000、2008、2020、2022 年提前减仓，但发表后（2018 年 8 月起）减仓的代价远大于躲开的损失。</li>
        <li>数据：新兴市场 1994 年才有指数基金，主窗口只能从 1995 年起，看不到 1987 年；ETF 上市前用 Vanguard / PIMCO 指数基金代理；大盘与现金用 Ken French 数据。月末收益，看不到月内回撤；原文在同一个收盘价读信号并交易，实盘最快是下一个交易日（晚一个月检验已做，C1 更差）。</li>
        <li>美国 1995–2026 的大盘和 v2.2 档位都被反复用过，即使通过最高也只能判「历史未证伪」。Keller 一系是没有经过同行评审的工作论文。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/canary-taa-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现用 pandas 独立重算 {data.replicationCompared} 组数字，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：Yahoo Finance；Kenneth R. French Data Library。
      </p>
    </article>
  )
}
