import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/strategy-optimize-r2.json'
import RecheckNote from './RecheckNote'

/** L-078 综合策略优化第二轮。数字来自 docs/research/strategy-optimize-r2-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const cumPct = (v: number | null): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`)
const { R1, R2, E1, B, H } = data.main
const GATE_IDS = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'] as const
const gateRow = (cand: 'R1' | 'R2', id: string) => data.gates[cand].rows.find(r => r.id === id)
const gateLabel = (id: string): string => (gateRow('R1', id) ?? gateRow('R2', id))!.label
const x9 = data.explore.find(r => r.id === 'X9')!
const x5a = data.explore.find(r => r.id === 'X5a')!
const x3a = data.explore.find(r => r.id === 'X3a')!
const x6a = data.explore.find(r => r.id === 'X6a')!
const b2020 = data.bottoms.find(b => b.trough === '2020-03')!
const b2009 = data.bottoms.find(b => b.trough === '2009-02')!
const fake = (key: string) => data.fake2002.find(r => r.key === key)!

const MAIN_ROWS = [
  { key: 'R2', label: 'R2 谷底回补 + 现金部分放管理期货（最多 15%）', s: R2 },
  { key: 'R1', label: 'R1 谷底回补（带续持）', s: R1 },
  { key: 'E1', label: '参照：现行 + 管理期货、不回补', s: E1 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]
const FAKE_LABEL: Record<string, string> = {
  H: '持有标普', B: '现行', E1: '现行 + 管理期货', R1: 'R1', R2: 'R2', X1: '照字面回补 6 个月（探索 X1）',
}

export default function StrategyOptimizeR2Study(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-strategy-optimize-r2" aria-labelledby="lab-strategy-optimize-r2-title" data-testid="lab-strategy-optimize-r2">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · R2 {data.gates.R2.verdict}、R1 {data.gates.R1.verdict} · 不改综合策略
      </p>
      <h3 id="lab-strategy-optimize-r2-title">综合策略优化第二轮：谷底回补 + 管理期货补位（不借钱）</h3>
      <RecheckNote id="L-078" />

      <div className="ss-cover lab-answer" data-testid="lab-strategy-optimize-r2-answer">
        <p className="ss-cover__summary">
          <strong>有一个组合在历史上没被证伪，但还不能改规则。</strong>R2 = 现行档位不变；恐慌消退、标普站回十个月均线后的 6 个月里，把空着的现金补满到 100% 股票，
          跌回均线下就停；平时现金部分放最多 15% 管理期货。全程不借钱。{data.window.start} 至 {data.window.end} 年化 {pct(R2.cagr)}，现行 {pct(B.cagr)}，持有标普 {pct(H.cagr)}；
          最大回撤 {pct(R2.mdd)}，只比现行（{pct(B.mdd)}）深 {(B.mdd - R2.mdd).toFixed(2)} 个百分点。事先定的 8 道门槛全过，判「{data.gates.R2.verdict}」。
          只做回补、不放管理期货的 R1 年化 {pct(R1.cagr)}，没跑赢持有标普，判「{data.gates.R1.verdict}」。
          两条保留：「跌回均线就停」是知道 2002 年假底之后加的，去掉它回撤会到 {pct(data.r2Literal.mdd)}；2010 年后 R2 年化 {pct(R2.post2010)}，仍跑不赢持有标普 {pct(H.post2010)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：第一轮（L-071～L-077）留下三条线索——现行在谷底后第一年明显落后；「恐慌消退 + 站回均线」信号专门对准谷底后（L-074，14 段赢 13 段，只输在 2002 年假底）；
        现金部分放管理期货几乎不加深回撤（L-077）。这一轮把它们组合成不借钱的写法，事先选两个做确认（R1、R2），其余 14 种只作探索；沿用 L-077 的统一月末口径，预注册在算任何组合之前提交。
        回补平均把股票比例从 {data.refill.avgEquityB}% 提到 {data.refill.avgEquityR1}%，主窗口里共 {data.refill.months} 个月、{data.refill.runs} 段。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-strategy-optimize-r2-main">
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

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-strategy-optimize-r2-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">R1 谷底回补</th>
              <th scope="col">R2 + 管理期货</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('R1', id)
              const b = gateRow('R2', id)
              return (
                <tr key={id}>
                  <th scope="row">{gateLabel(id)}</th>
                  <td>{a ? `${a.pass ? '过' : '不过'}：${a.text}` : '—'}</td>
                  <td>{b ? `${b.pass ? '过' : '不过'}：${b.text}` : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：回补的时点有信息——把信号月随机平移 455 次，没有一次比实际更好（p {data.placeboP.toFixed(3)}）。R1 的失败是「不够」而不是「有害」：每道门槛里它都比现行多（+0.3 到 +1.7 个百分点），差的是持有标普那条线。
        R2 的余量不大：回撤离 1 个百分点的容差约 0.5；管理期货部分是静态分散，它的证据来自之前的管理期货研究（L-055），这一轮只检验回补在它之上是否还有增量。
      </p>

      <h4 className="ss-h3">谷底后第一年</h4>
      <TableWrap label="谷底后 12 个月累计收益">
        <table className="cs-table" data-testid="lab-strategy-optimize-r2-bottoms">
          <thead>
            <tr>
              <th scope="col">谷底</th>
              <th scope="col" className="num">持有标普</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">R1</th>
              <th scope="col" className="num">R2</th>
              <th scope="col" className="num">回补月数</th>
            </tr>
          </thead>
          <tbody>
            {data.bottoms.map(b => (
              <tr key={b.trough}>
                <th scope="row">{b.trough}{b.longWindow ? '（长窗口）' : ''}</th>
                <td className="num">{cumPct(b.H)}</td>
                <td className="num">{cumPct(b.B)}</td>
                <td className="num">{cumPct(b.R1)}</td>
                <td className="num">{cumPct(b.R2)}</td>
                <td className="num">{b.refillMonths}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>改善最大的是 2020 年（现行 {cumPct(b2020.B)}，R1 {cumPct(b2020.R1)}，大盘 {cumPct(b2020.H)}）和 2009 年（{cumPct(b2009.B)} → {cumPct(b2009.R1)}）；1991 年几乎没变，回补窗口 4 月才开始。</li>
        <li>2002 年真正的谷底之后没有信号（恐慌读数还在、波动没回落），那段反弹 R1 和现行一样。</li>
      </ul>

      <h4 className="ss-h3">2002 年假底</h4>
      <TableWrap label="2002 年假底">
        <table className="cs-table" data-testid="lab-strategy-optimize-r2-fake">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">2002-04 至 2002-10</th>
              <th scope="col" className="num">2000–2003 年最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.fake2002.map(r => (
              <tr key={r.key}>
                <th scope="row">{FAKE_LABEL[r.key]}</th>
                <td className="num">{cumPct(r.cum)}</td>
                <td className="num">{pct(r.dd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-strategy-optimize-r2-fake-note">
        2002 年 3 月的信号让 R1 在 4 月从五成补到满仓，当月大盘跌约 5%；4 月底标普跌回均线下，回补就停了，R1 在这一段 {cumPct(fake('R1').cum)}。
        照字面持有 6 个月是 {cumPct(fake('X1').cum)}。这条「跌回均线就停」是为这一段加的，所以 2002 年不能算证据，只能说规则没被它打穿；下一次假底未必第一个月就跌回均线下。
      </p>

      <h4 className="ss-h3">探索：14 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-strategy-optimize-r2-explore">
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
                <th scope="row">{r.id === 'E3' ? '参照' : r.id} {r.label}</th>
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
        <li><strong>削回撤的是「持有期间仍站在均线上」</strong>：信号里去掉「站回均线」但保留这一条（X3a）{pct(x3a.cagr)} / {pct(x3a.mdd)}，和 R1 几乎一样；两条都去掉回撤到 −42%。</li>
        <li><strong>管理期货越多年化越高，回撤基本不变</strong>：剩余现金全部放管理期货（X5a）{pct(x5a.cagr)} / {pct(x5a.mdd)}，但它就是第一轮的 E3 加回补，E3 的时点检验不过，不能升级。</li>
        <li>「只在宏观偏防守时让趋势降仓」不借钱时只多 {pts(x6a.dB)} 个百分点；第一轮带杠杆的好成绩大半来自杠杆。</li>
        <li data-testid="lab-strategy-optimize-r2-x9">
          <strong>最有意思的一格</strong>：R2 再加「宏观偏进攻时忽略破位」和「安静破位才降到三成」（X9），年化 {pct(x9.cagr)}、回撤 {pct(x9.mdd)}，
          是唯一年化高过持有、回撤又比现行浅的格子，2010 年起对现行 {pts(x9.post2010dB)}。但它有三个模块、在看过的数据上叠加，只能当以后前推的对照组。
        </li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改</strong>。R2「历史未证伪」，下一步按规则是建前推影子记录，判定条件要事先写定，再由你决定。它放在「通过检验」页，没有加入综合策略的理由写在本页签开头。</li>
        <li><strong>关键的一条规则是事后加的</strong>（跌回均线就停）；历史上能检验它的只有 2002 年一次。</li>
        <li><strong>2010 年以后仍跑不赢持有标普</strong>；1987、2020 年的急跌仍然全吃，这一轮没解决。</li>
        <li><strong>口径</strong>：月末收益，看不到月内回撤；管理期货是 AQR 因子模拟收益（扣 1.5%/年，只到 2026-05），实盘要用 DBMF、KMLM 等替代；持有标普用 Ken French 大盘代理。美国 1973–2026 和这些信号都反复用过，最高只能判「历史未证伪」。</li>
      </ul>
      <p className="ss-p">
        预注册、线索、逐条门槛和探索明细见 docs/research/strategy-optimize-r2-2026-11-30/（IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算信号与管理期货，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：AQR Capital Management, LLC.；Kenneth R. French Data Library；FRED。
      </p>
    </article>
  )
}
