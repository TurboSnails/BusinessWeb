import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/divergent-late-cycle.json'

type MainRow = (typeof data.main)[number]

const byId = (id: string): MainRow => data.main.find(r => r.id === id)!
const C1 = byId('C1')
const C2 = byId('C2')
const T = byId('T')
const V22 = byId('v22')
const HOLD = byId('hold')
const desc = (id: string) => data.describe.find(r => r.id === id)!

/** 年化差，写成「+0.50 个百分点」里的数字部分 */
function pp(value: number): string {
  const body = Math.abs(value * 100).toFixed(2)
  return value < 0 ? `−${body}` : `+${body}`
}

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

const IDEAS: { id: string; name: string; source: string }[] = [
  { id: 'I1', name: '全清满仓：趋势向上、裂缝最多 1 道时至少 100%（C1）', source: '裂缝是同步指标，不亮说明眼下没有东西在坏；过热不预示更差' },
  { id: 'I2', name: '预警 + 破位双确认：跌破均线且裂缝 ≥ 3 时直接降到 30%（C2 = I1 + I2）', source: '裂缝擅长确认「下跌已开始」' },
  { id: 'I3', name: '过热 = 动量延续：偏热且趋势向上不降仓', source: '纳指、行业过热之后一年不更差、回撤更浅' },
  { id: 'I4', name: '偏热时只拿掉杠杆（M13 上限 1.0）', source: '过热后崩盘概率略升（7.6% 对 6.3%）' },
  { id: 'I5', name: '过热 + 流动性收紧同时出现才降仓', source: '德鲁肯米勒「流动性决定大盘」' },
  { id: 'I6', name: '十个弱信号投票，只看极端票数', source: '雷达快慢指标平均后互相抵消' },
  { id: 'I7', name: '看变化：宽度 3 个月骤降、热度刚退', source: '宽度推力的镜像' },
  { id: 'I8', name: '跨资产确认：利差 + 金银比 + 破位', source: '信用、商品、价格三方都坏才算真坏' },
  { id: 'I9', name: '反向用压力：裂缝 ≥ 3 且离高点 ≥ 10% 后加仓 6 个月', source: '利差 + VIX 急升后 17 段 16 段上涨' },
]

export default function DivergentLateCycleStudy(): JSX.Element {
  const quiet = desc('trendDown_n<=2')
  const noisy = desc('trendDown_n>=3')
  const upQuiet = desc('trendUp_n<=1')
  const upNoisy = desc('trendUp_n>=2')
  const cur = data.current
  return (
    <article className="ss-section lab-study" id="lab-divergent-late-cycle" aria-labelledby="lab-divergent-late-cycle-title" data-testid="lab-divergent-late-cycle">
      <p className="lab-status">2026-11-30 · L-072 · 发散再研究 · C1、C2 都不通过 · 不改仓位规则</p>
      <h3 id="lab-divergent-late-cycle-title">牛市后期 / 过热 / 预警，反过来用行不行</h3>

      <div className="ss-cover lab-answer" data-testid="lab-divergent-late-cycle-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          没有找到更好的。把预警反过来用——裂缝不亮、趋势向上时满仓（C1），再加「跌破均线且裂缝 ≥ 3 时降到三成」（C2）——年化 {fmtPct(C1.cagr, 2)} 和 {fmtPct(C2.cagr, 2)}，
          都没超过持有标普的 {fmtPct(HOLD.cagr, 2)}，两个都不通过。同样的满仓地板不看裂缝、只看趋势，年化反而是 {fmtPct(T.cagr, 2)}：
          裂缝连当「全清确认」都在帮倒忙，它的信息方向是反的。
        </p>
        <p className="ss-p">
          美国 1973–2026 年数据已用过约 90 次，这一轮最高只能到「历史未证伪」；探索里再好看的格子也不算结论。不改综合策略、说明书和五道裂缝的定义。
        </p>
      </div>

      <h4 className="ss-h3">原研究的共同问题</h4>
      <ul className="ss-list">
        <li><strong>过热是动量的副产品</strong>：纳指、半导体、小盘、行业过热之后一年都不更差，信息只在尾部（崩盘概率略升）。</li>
        <li><strong>预警是同步指标</strong>：五道裂缝高点前 6 个月平均只亮 0.83 项、高点后 2.33 项，等凑齐时下跌已经开始。</li>
        <li><strong>压力极端值是反向的</strong>：利差 + VIX 急升后多数上涨，央行扩表是危机的结果，顺着压力减仓往往减在低点。</li>
      </ul>

      <h4 className="ss-h3">试过的 9 个新点子</h4>
      <TableWrap label="发散出的新点子与来源">
        <table className="cs-table" data-testid="lab-divergent-late-cycle-ideas">
          <thead>
            <tr>
              <th scope="col">点子</th>
              <th scope="col">来源</th>
            </tr>
          </thead>
          <tbody>
            {IDEAS.map(i => (
              <tr key={i.id}>
                <th scope="row">{i.id} {i.name}</th>
                <td>{i.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">确认候选与对照（1973-03 至 2026-10，含 0.1% 成本）</h4>
      <TableWrap label="确认候选、对照与基准的年化和回撤" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-late-cycle-table">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">规则</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">月度最大回撤</th>
              <th scope="col" className="num">日收盘最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">1973–1999<span className="lab-th-sub">年化</span></th>
              <th scope="col" className="num">2000–2026<span className="lab-th-sub">年化</span></th>
              <th scope="col" className="num">晚一个月<span className="lab-th-sub">年化</span></th>
            </tr>
          </thead>
          <tbody>
            {data.main.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.label}</th>
                <td className="num">{fmtPct(r.cagr, 2)}</td>
                <td className="num">{fmtPct(r.maxDd, 2)}</td>
                <td className="num">{fmtPct(r.dailyMaxDd, 2)}</td>
                <td className="num">{fmtNum(r.sharpe)}</td>
                <td className="num">{fmtNum(r.avgE, 2)}</td>
                <td className="num">{fmtPct(r.h1Cagr, 2)}</td>
                <td className="num">{fmtPct(r.h2Cagr, 2)}</td>
                <td className="num">{fmtPct(r.lag3Cagr, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        C1 比现行 v2.2 多 {pp(C1.cagr - V22.cagr)} 个百分点，但把同样多的满仓月随机平移到别的时间，中位数也多 {pp(data.placebo.C1.median)}（时点检验 p {fmtNum(data.placebo.C1.p, 2)}）：
        多出来的几乎全是「平均仓位更高」，不是时机。1987、2020 年这类事前没有裂缝的急跌，C1、C2 都是满仓进去的。
      </p>

      <h4 className="ss-h3">判定：8 道门槛</h4>
      <TableWrap label="两个确认候选逐条门槛">
        <table className="cs-table" data-testid="lab-divergent-late-cycle-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 全清满仓</th>
              <th scope="col">C2 加双确认减仓</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.id} {g.label}</th>
                <td><Mark ok={g.C1} /></td>
                <td><Mark ok={g.C2} /></td>
              </tr>
            ))}
            <tr>
              <th scope="row">结论</th>
              <td>{data.verdict.C1}</td>
              <td>{data.verdict.C2}</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">为什么失败：裂缝是反向指标</h4>
      <p className="ss-p">按信号月的状态分组，看之后一个月标普的收益（年化均值）：</p>
      <TableWrap label="趋势与裂缝分组后的标普后续收益">
        <table className="cs-table" data-testid="lab-divergent-late-cycle-describe">
          <thead>
            <tr>
              <th scope="col">状态</th>
              <th scope="col" className="num">月数</th>
              <th scope="col" className="num">之后年化均值</th>
              <th scope="col" className="num">下跌月占比</th>
            </tr>
          </thead>
          <tbody>
            {data.describe.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.months}</td>
                <td className="num">{fmtPct(r.meanAnnual, 1)}</td>
                <td className="num">{fmtPct(r.negShare, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>趋势向上时，裂缝亮 2 道以上的月份之后反而涨得更多（{fmtPct(upNoisy.meanAnnual, 1)} 对 {fmtPct(upQuiet.meanAnnual, 1)}），C1 恰好在这些月份不满仓。</li>
        <li>跌破均线且裂缝 ≥ 3 的「吵闹破位」多是恐慌底部（之后 {fmtPct(noisy.meanAnnual, 1)}），C2 在这时减到三成，正好减在反弹前。</li>
        <li>真正糟糕的是「安静的破位」：趋势向下、裂缝不多，之后只有 {fmtPct(quiet.meanAnnual, 1)}。这是看过本表后才有的想法，只能探索；美国这段历史不能再判定，要用 1928–1972 年数据另立预注册。</li>
      </ul>

      <h4 className="ss-h3">探索网格（只报告，不能据此下结论）</h4>
      <p className="lab-legend">差值对 v2.2（标「M13」的三行对 M13），单位为个百分点；安慰剂 p 未校正。</p>
      <TableWrap label="探索写法的年化、回撤与时点检验" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-divergent-late-cycle-explore">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">年化差</th>
              <th scope="col" className="num">晚一个月差</th>
              <th scope="col" className="num">安慰剂 p</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.label}{r.base === 'M13' ? '（M13）' : ''}</th>
                <td className="num">{fmtPct(r.cagr, 2)}</td>
                <td className="num">{fmtPct(r.maxDd, 2)}</td>
                <td className="num">{fmtNum(r.avgE, 2)}</td>
                <td className="num">{pp(r.deltaVsBase)}</td>
                <td className="num">{pp(r.lag3Delta)}</td>
                <td className="num">{fmtNum(r.placeboP, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>所有「减仓」类写法（过热 + 流动性收紧、弱信号投票、宽度骤降、跨资产确认）年化都低于 v2.2，回撤也没变浅。</li>
        <li>所有「不减仓 / 加仓」类写法年化更高、回撤更深，提升基本由平均仓位决定。只看趋势的地板 {fmtPct(T.cagr, 2)} / {fmtPct(T.maxDd, 2)} 是不加杠杆里最好的，但前段年化低于持有、晚一个月就不如持有、时点检验 p {fmtNum(data.placebo.T.p, 2)}。</li>
        <li>反向用压力（压力确认后加仓）收益最高，但 2008 年信号后又跌三成，回撤比持有还深，与深跌后加杠杆、金银比 + 波动双高加杠杆的失败方式相同。</li>
      </ul>

      <p className="ss-p">
        当前读数（{cur.d} 信号月）：{cur.heat === 'hot' ? '偏热' : '不偏热'}，裂缝 {cur.n} 道，趋势{cur.trendUp ? '向上' : '向下'}；按 C1 不是全清，仓位同 v2.2（{fmtPct(cur.eV22, 0)}）。只是描述，不构成操作建议。
        预注册提交 {data.prereg}；完整记录见 docs/research/divergent-late-cycle-2026-11-30/（IDEAS、SPEC、RESULTS，主实现 run.py 与独立第二实现 replicate.mjs 一致）。
      </p>
    </article>
  )
}
