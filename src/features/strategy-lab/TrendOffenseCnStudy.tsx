import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/trend-offense-cn.json'

/** L-088 朋友 ETF 规则装在进攻资产（创业板）上。数字来自 docs/research/trend-offense-cn-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const tot = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const { C1, C2, H, rule300, holdCyb, sameC1 } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const crash = data.segments.find(s => s.id === 'crash2015')!
const e10 = data.explore.find(r => r.id === 'E10')!
const y2015 = data.years.C1['2015']
const h2015 = data.years.H['2015']
const cost2 = data.costs.find(c => c.cost === 0.002)!
const etfCyb = data.etf.find(e => e.code === '159915')!

interface MainStat { cagr: number; mdd: number; sharpe: number; inMarket: number; ddPeak?: string; ddTrough?: string }
const MAIN_ROWS: Array<{ key: string; label: string; s: MainStat }> = [
  { key: 'C1', label: 'C1 同一条规则，买卖创业板指（含分红）', s: C1 },
  { key: 'C2', label: 'C2 规则买卖沪深 300，沪深 300 站上 10 个月均线时换成创业板', s: C2 },
  { key: 'H', label: '对照：一直持有沪深 300（含分红）', s: H },
  { key: 'rule300', label: '现行影子运行的写法：规则买卖沪深 300', s: rule300 },
  { key: 'holdCyb', label: '一直持有创业板指（含分红）', s: holdCyb },
  { key: 'sameC1', label: `一直只拿 ${sameC1.inMarket.toFixed(0)}% 创业板、其余现金`, s: sameC1 },
]
const SEG_COLS = [
  { key: 'C1', label: 'C1' }, { key: 'C2', label: 'C2' }, { key: 'H', label: '持有沪深 300' },
  { key: 'rule300', label: '规则 × 沪深 300' }, { key: 'holdCyb', label: '持有创业板' },
] as const

export default function TrendOffenseCnStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-trend-offense-cn" aria-labelledby="lab-trend-offense-cn-title" data-testid="lab-trend-offense-cn">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改影子运行、不改任何仓位规则
      </p>
      <h3 id="lab-trend-offense-cn-title">朋友的「择时 + 只认金叉」换到创业板上：进攻能不能明显更强、回撤差不多？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-trend-offense-cn-answer">
        <p className="ss-cover__summary">
          <strong>历史上做到了，但几乎全靠 2015 年那一轮泡沫，不够稳，页面按不通过处理。</strong>
          同一条规则一个参数不改，只把买卖的对象从沪深 300 换成创业板指：{data.window.start} 至 {data.window.end} 年化 {pct(C1.cagr)}，一直持有沪深 300 {pct(H.cagr)}，
          多 {pts(C1.cagr - H.cagr)} 个百分点；最大回撤 {pct(C1.mdd)} 对 {pct(H.mdd)}，差不多。事先写定的三条进攻门槛全过。
          但去掉 {data.r4Year} 年（那一年规则 {tot(y2015)}，沪深 300 {tot(h2015)}）后反而落后；成本翻倍后只多 {pts(cost2.C1.cagr - H.cagr)}；
          时点检验校正后不显著——判「{data.gates.C1.verdict}」。
          「平时守沪深 300、大牛市才换创业板」（C2）年化 {pct(C2.cagr)}，比现行写法（{pct(rule300.cagr)}）还低，判「{data.gates.C2.verdict}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：旧研究（L-004、L-056、L-063）一致发现这条规则最稳的本事是「少跌」——不管用在哪个指数上，最大回撤大多被砍到 −20% 至 −40%，代价是牛市里只有三四成时间在场。
        用户的想法是：既然它像趋势，就该装在跌得深、也涨得猛的进攻资产上，用少跌换来的空间去吃大段上涨。学术上，趋势过滤在越颠簸的资产上增益越大（美股按波动分组、全球大中小盘指数都看到过），但那是对「同一资产一直持有」的增益。
        <strong>怎么测</strong>：用创业板指全收益（2010 年起，本站第一次当作买卖对象），按「进攻型」门槛和一直持有沪深 300 比；每次买卖扣 0.1%，空仓不计息。预注册在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">主要数字</h4>
      <TableWrap label="两个候选与对照">
        <table className="cs-table" data-testid="lab-trend-offense-cn-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">在场时间</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}{r.s.ddPeak && r.s.ddTrough ? `（${r.s.ddPeak.slice(0, 7)} → ${r.s.ddTrough.slice(0, 7)}）` : ''}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.inMarket.toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：C1 的最大回撤不在 2015 年股灾（那半年它还是正的，{tot(crash.C1.total)}），而在 2016–2018 年的慢熊——创业板反复反弹又跌破，规则来回进出，累计跌了四成多，和持有沪深 300 的最深一跌差不多。
        所以「回撤差不多」成立，但这个「差不多」是 −45% 级别，不是现行写法的 {pct(rule300.mdd)}。
        C1 比「一直只拿三成创业板」多 {pts(C1.cagr - sameC1.cagr)} 个百分点，说明进出时点有点用，但统计上分辨不出来。
      </p>

      <h4 className="ss-h3">逐条门槛（进攻型）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-trend-offense-cn-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 换装创业板</th>
              <th scope="col">C2 大牛市才换</th>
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

      <h4 className="ss-h3">分段看（区间总收益 / 区间内最大回撤）</h4>
      <TableWrap label="分段表现">
        <table className="cs-table" data-testid="lab-trend-offense-cn-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              {SEG_COLS.map(c => <th key={c.key} scope="col" className="num">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.id}>
                <th scope="row">{s.label}（{s.from} 至 {s.to}）</th>
                {SEG_COLS.map(c => <td key={c.key} className="num">{tot(s[c.key].total)} / {pct(s[c.key].mdd)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>急跌里有用</strong>：2015 年股灾、2018 年熊市，C1 都比持有沪深 300、持有创业板少跌一大截。</li>
        <li><strong>慢熊里吃亏</strong>：2021–2024 年 C1 跌 {tot(data.segments.find(s => s.id === 'bear2124')!.C1.total)}，比现行写法（{tot(data.segments.find(s => s.id === 'bear2124')!.rule300.total)}）差很多——进攻资产的假金叉更多。</li>
        <li><strong>C2 为什么更差</strong>：沪深 300 走强时领涨的常是大盘蓝筹而不是创业板（2014、2017、2024 年），按沪深 300 的趋势去换创业板，经常换错。</li>
      </ul>

      <h4 className="ss-h3">最近还有效吗（换起点看，事后补充，只会更严）</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-trend-offense-cn-recent">
          <thead>
            <tr>
              <th scope="col">起点（到 {data.window.end}）</th>
              <th scope="col" className="num">C1 年化 / 回撤</th>
              <th scope="col" className="num">持有沪深 300</th>
              <th scope="col" className="num">规则 × 沪深 300</th>
              <th scope="col">C1 仍多赚且回撤不更深？</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.C1.cagr)} / {pct(r.C1.mdd)}</td>
                <td className="num">{pct(r.H.cagr)} / {pct(r.H.mdd)}</td>
                <td className="num">{pct(r.rule300.cagr)} / {pct(r.rule300.mdd)}</td>
                <td>{r.r6.C1 ? '是' : '否'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        起点挪到 2014 年初，C1 的优势就没了（那年下半年沪深 300 大涨，规则在创业板上几乎踏空）；2023 年起多赚不少，但回撤比持有沪深 300 更深。这张表是研究中途补充的要求，只用来让结论更严，不改判定。
      </p>

      <h4 className="ss-h3">ETF 上市后（只作描述，不参与判定）</h4>
      <TableWrap label="ETF 描述性对照">
        <table className="cs-table" data-testid="lab-trend-offense-cn-etf">
          <thead>
            <tr>
              <th scope="col">ETF（起算日）</th>
              <th scope="col" className="num">规则 × 该 ETF</th>
              <th scope="col" className="num">一直持有该 ETF</th>
              <th scope="col" className="num">一直持有沪深300ETF</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.filter(e => e.code !== '510300').map(e => (
              <tr key={e.code}>
                <th scope="row">{e.code} {e.name}{e.tag ? `（${e.tag}）` : ''}，{e.from} 起</th>
                <td className="num">{pct(e.rule.cagr)} / {pct(e.rule.mdd)}</td>
                <td className="num">{pct(e.hold.cagr)} / {pct(e.hold.mdd)}</td>
                <td className="num">{pct(e.hold510300.cagr)} / {pct(e.hold510300.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        影子运行的口径（次日开盘成交）下，创业板 ETF 的规则版 {pct(etfCyb.rule.cagr)}，持有沪深300ETF {pct(etfCyb.hold510300.cagr)}，方向与指数一致。科创 50、半导体看起来最好，但正是朋友优选名单里看过结果的品种、样本只有 5–7 年。
        东财、腾讯的「前复权」是减法复权，早年涨跌被放大，这里改用按比例复权的含息价格。
      </p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-trend-offense-cn-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">标注</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">比持有沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.tag}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pts(r.diffVsH)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>中证 1000、中证 500 换装后只比持有沪深 300 多 {pts(data.explore.find(r => r.id === 'E1')!.diffVsH)} / {pts(data.explore.find(r => r.id === 'E2')!.diffVsH)} 个百分点：高弹性本身不是增益来源。</li>
        <li>信息技术、半导体、科创 50 很好看，证券公司同样高弹性却不行——好看的是「事后挑中了后来最强的资产」，不是规则。</li>
        <li data-testid="lab-trend-offense-cn-e10">
          值得留作线索的一格：用沪深 300 的金叉死叉决定进出、进场时拿创业板（E10），年化 {pct(e10.cagr)}、回撤 {pct(e10.mdd)}。它是看过 C1、C2 结果后拆出来的，只能等前推记录验证。
        </li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改影子运行、不改任何仓位规则、不进综合策略。</strong>C1 是「部分成立（历史）」，页面按不通过显示；想继续，唯一干净的办法是把「规则 × 创业板 ETF」放进 2026-12 起的前推记录，三年后再看。</li>
        <li><strong>数据看过</strong>：创业板的走势人尽皆知，规则又是看着 2019 年以后的 ETF 定的；即使稳健性全过，最高也只能判「历史未证伪」。</li>
        <li><strong>成本</strong>：每年约 {C1.tradesPerYear.toFixed(0)} 次进出；单边成本每多 0.1%，年化少约 1.2 个百分点。</li>
        <li>空仓不计息、死叉当天收盘卖（略偏乐观）沿用旧研究口径；空仓买货币基金时 C1 年化 {pct(data.cash.C1.cagr)}（只作敏感性）。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/trend-offense-cn-2026-11-30/（LITERATURE、IDEAS、SPEC、CLARIFY-1、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字（最大差 {data.replication.maxDiff.toExponential(1)}），
        并用影子运行同一份规则代码逐日核对净值。数据：中证指数官网、国证指数官网（创业板指全收益）、东方财富（ETF 日线）。
      </p>
    </article>
  )
}
