import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/divergent-cn-timing.json'

type Confirm = (typeof data.confirm)[number]
type Explore = (typeof data.explore)[number]

const GATES = [
  { id: 'G1', name: '夏普比满仓高 ≥ 0.05', show: (c: Confirm) => `${fmtNum(c.sharpe)} 对 ${fmtNum(c.sharpeB100)}` },
  { id: 'G2', name: '回撤比同平均仓位浅 ≥ 3 个百分点', show: (c: Confirm) => `${fmtPct(c.mdd)} 对 ${fmtPct(c.mddBavg)}` },
  { id: 'G3', name: '波动比 ≤ 0.97', show: (c: Confirm) => fmtNum(c.sigmaRatio) },
  { id: 'G4', name: '大跌段损失比 ≤ 0.90', show: (c: Confirm) => fmtNum(c.lossRatio) },
  { id: 'G5', name: '前后两半都比满仓好', show: (c: Confirm) => c.halves.map(h => `${fmtNum(h.sharpeC)} 对 ${fmtNum(h.sharpeB100)}`).join('；') },
  { id: 'G6', name: '时机安慰剂 p ≤ 0.10（校正后）', show: (c: Confirm) => fmtNum(c.holm) },
  { id: 'G7', name: '成本 0.3% 时夏普仍不低于满仓', show: (c: Confirm) => fmtNum(c.cost03) },
  { id: 'G8', name: '15 个指数里 ≥ 8 个同样成立', show: (c: Confirm) => `${c.nBreadth}/15` },
] as const

const RULES: Record<string, string> = {
  C1: '跌停潮（全市场 ≥ 5% 股票跌停后半仓 20 日）、12 个月动量为负、成交额 20 日均 ≥ 之前一年的 2 倍，任一响起就半仓',
  C2: '同样三个信号，每响一个减 25% 仓位',
}
const BIG4 = [
  { id: '2008', name: '2008 年' },
  { id: '2015', name: '2015 年' },
  { id: '2018', name: '2018 年' },
  { id: '2021-23', name: '2021–23 年' },
] as const

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

const signed = (v: number): string => (v > 0 ? `+${v.toFixed(3)}` : v < 0 ? `−${Math.abs(v).toFixed(3)}` : '0.000')

export default function DivergentCnTimingStudy(): JSX.Element {
  const [c1, c2] = data.confirm
  const r1 = data.refs.find(r => r.id === 'R1')!
  const e6 = data.explore.find(r => r.id === 'E6')!
  const e1 = data.explore.find(r => r.id === 'E1')!
  const x1 = data.explore.find(r => r.id === 'X1')!
  const rows: Array<{ id: string; name: string; w: number; ann: number; sharpe: number; mdd: number; mddBavg: number; sigmaRatio: number; lossRatio: number }> = [
    ...data.refs, c1, c2,
  ]
  return (
    <article className="ss-section lab-study" id="lab-divergent-cn-timing" aria-labelledby="lab-divergent-cn-timing-title" data-testid="lab-divergent-cn-timing">
      <p className="lab-status">2026-11-30 · 已完成 · L-075 · 发散性再研究 · C1 不通过、C2 部分成立 · 不改仓位规则</p>
      <h2 id="lab-divergent-cn-timing-title">A 股择时按专长分工：急跌、慢熊、泡沫各交给擅长的信号</h2>
      <div className="ss-cover lab-answer" data-testid="lab-divergent-cn-timing-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          没有找到更好的。把跌停潮（急跌）、12 个月动量（慢熊）、成交额翻倍（泡沫）合在一起，沪深 300 全收益 {data.window[0].slice(0, 4)}–{data.window[1].slice(0, 4)} 年两种合成写法的夏普只有 {fmtNum(c1.sharpe)} 和 {fmtNum(c2.sharpe)}，低于一直满仓的 {fmtNum(data.b100.sharpe)}，更低于原来的跌停潮单项 {fmtNum(r1.sharpe)}。动量和成交额这两条腿在 A 股本身就是负贡献，合进去把跌停潮的好处稀释了。
        </p>
        <p className="ss-p">
          这一轮先诊断了原研究各自擅长什么：朋友择时擅长持续多月的慢熊、怕急跌和震荡；跌停潮擅长连续多波的流动性危机、怕单次恐慌后的反弹；估值只在泡沫和极便宜两端有用。据此提出 10 个点子，挑 2 个不在冷却期的写成预注册（提交 {data.prereg}），其余做探索。数据都看过，最高只能判「历史未证伪」，这次两个都没到。
        </p>
      </div>

      <h3 className="ss-h3">两个预注册写法的判定</h3>
      <TableWrap label="两个合成写法逐条门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-cn-timing-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">门槛</th>
              <th scope="col">{c1.name}<span className="lab-rule">{RULES.C1}</span></th>
              <th scope="col">{c2.name}<span className="lab-rule">{RULES.C2}</span></th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(g => (
              <tr key={g.id}>
                <th scope="row" className="lab-sticky">{g.id} {g.name}</th>
                {[c1, c2].map(c => (
                  <td key={c.id}><Mark ok={c.gates[g.id]} /> <span className="lab-th-sub">{g.show(c)}</span></td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">结论</th>
              <td><strong>{c1.verdict}</strong></td>
              <td><strong>{c2.verdict}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">和原研究放在一起比（同一窗口、同一记账）</h3>
      <TableWrap label="合成写法与原研究单项对比" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-cn-timing-compare">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">同仓位</span></th>
              <th scope="col" className="num">波动比</th>
              <th scope="col" className="num">大跌段损失比</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className="lab-sticky">一直满仓</th>
              <td className="num">1.00</td>
              <td className="num">{fmtPct(data.b100.ann)}</td>
              <td className="num">{fmtNum(data.b100.sharpe)}</td>
              <td className="num">{fmtPct(data.b100.mdd)}</td>
              <td className="num">—</td>
              <td className="num">—</td>
            </tr>
            {rows.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.name}</th>
                <td className="num">{fmtNum(r.w, 2)}</td>
                <td className="num">{fmtPct(r.ann)}</td>
                <td className="num">{fmtNum(r.sharpe)}</td>
                <td className="num">{fmtPct(r.mdd)}<span className="lab-th-sub">{fmtPct(r.mddBavg)}</span></td>
                <td className="num">{fmtNum(r.sigmaRatio)}</td>
                <td className="num">{fmtNum(r.lossRatio)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-divergent-cn-timing-why">
        <li>动量腿：A 股下跌后 12 个月动量转负时往往已跌完一半，2011–2014 年震荡里反复翻转；单项大跌段损失比 {fmtNum(data.refs.find(r => r.id === 'R3')!.lossRatio)}，比同仓位还多跌。</li>
        <li>成交额腿：成交额翻倍共 {data.heatEpisodes} 段，多数在行情启动或中段（2006–07、2009、2014-11、2019、2020、2024-10），接近顶部的只有 2009、2010 和 2015 年三段。在 A 股，放量更常是牛市开始而不是结束。</li>
        <li>朋友择时的夏普最高，但平均只有约三成仓位，同仓位下波动是静态持有的 {fmtNum(data.refs.find(r => r.id === 'R2')!.sigmaRatio, 1)} 倍，与原研究「同仓位降波动未达到」一致。</li>
      </ul>

      <h3 className="ss-h3">四次大跌里的区间跌幅</h3>
      <TableWrap label="四次大跌区间跌幅" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-cn-timing-big4">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">大跌</th>
              <th scope="col" className="num">C1 合成<span className="lab-th-sub">同仓位</span></th>
              <th scope="col" className="num">跌停潮单项<span className="lab-th-sub">同仓位</span></th>
              <th scope="col" className="num">一直满仓</th>
            </tr>
          </thead>
          <tbody>
            {BIG4.map(b => (
              <tr key={b.id}>
                <th scope="row" className="lab-sticky">{b.name}</th>
                <td className="num">{fmtPct(data.big4.C1[b.id].C)}<span className="lab-th-sub">{fmtPct(data.big4.C1[b.id].Bavg)}</span></td>
                <td className="num">{fmtPct(data.big4.R1[b.id].C)}<span className="lab-th-sub">{fmtPct(data.big4.R1[b.id].Bavg)}</span></td>
                <td className="num">{fmtPct(data.big4.C1[b.id].B100)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">探索：其余点子（只描述，不能据此采用）</h3>
      <TableWrap label="探索写法" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-cn-timing-explore">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">同仓位</span></th>
              <th scope="col" className="num">平移 p</th>
              <th scope="col" className="num">两半夏普差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map((e: Explore) => (
              <tr key={e.id}>
                <th scope="row" className="lab-sticky">{e.name}</th>
                <td className="num">{fmtNum(e.w, 2)}</td>
                <td className="num">{fmtNum(e.sharpe)}</td>
                <td className="num">{e.never ? '从未触发' : <>{fmtPct(e.mdd)}<span className="lab-th-sub">{fmtPct(e.mddBavg)}</span></>}</td>
                <td className="num">{e.never ? '—' : fmtNum(e.p)}</td>
                <td className="num">{e.halves.map(signed).join(' / ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-divergent-cn-timing-findings">
        <li>最好看的是「跌停潮 + 动量 + 高波动」（E6）：夏普 {fmtNum(e6.sharpe)}、平移 p {fmtNum(e6.p)}。拆开看，起作用的是高波动减仓本身（X1，夏普 {fmtNum(x1.sharpe)}、p {fmtNum(x1.p)}）。X1、X2 是看过 E6 后拆出来的，属于事后挑选，只能作为下一轮前推的线索。</li>
        <li>朋友择时改成「空仓时留半仓」再叠跌停潮（E1）几乎过了全部门槛：夏普 {fmtNum(e1.sharpe)}、损失比 {fmtNum(e1.lossRatio)}（门槛 0.90）、p {fmtNum(e1.p)}。但它是朋友择时在冷却期内的参数变体，要等 2027-02-26 以后另写预注册、只用前推数据判定。</li>
        <li>「只在单边行情时择时」方向反了：单边时择时更差，震荡时择时夏普反而高，但前后两半一正一负。</li>
        <li>踩踏后的反弹确实存在：跌停占比 ≥ 10% 的首次触发 {data.rebound.n} 次，之后 60 日平均 {fmtPct(data.rebound.mean60, 1, true)}（平常 {fmtPct(data.rebound.uncond60, 1, true)}），但 {data.rebound.neg60} 次仍为负、均值靠 2007 年两次撑起；加仓写法几乎没有多赚。</li>
        <li>港股交叉确认、估值门控（股息率代理）都没有帮助；按全历史分位，2009 年以后股息率从未进入「贵」。</li>
      </ul>

      <h3 className="ss-h3">限制与处理</h3>
      <ul className="ss-list" data-testid="lab-divergent-cn-timing-limits">
        <li>跌停潮、沪深 300 走势、成交额都是看过的数据；十八年里真正的流动性危机只有 2008、2015 两次，检验力很低。</li>
        <li>{data.report.window[0]} 至 {data.report.window[1]} 没有跌停占比（锁箱期不读个股），只能算动量与成交额两腿：夏普 {fmtNum(data.report.C1prime)} / {fmtNum(data.report.C2prime)}，满仓 {fmtNum(data.report.B100)}，不参与判定。</li>
        <li>Python 第二实现独立核对 {data.check.items} 个主数字，最大相对差 {data.check.maxRelDiff.toExponential(1)}，只证明代码没写错。</li>
        <li>不改综合策略、不改说明书；跌停潮单项（L-047）的结论不变。历史统计，不构成买卖建议。</li>
      </ul>
    </article>
  )
}
