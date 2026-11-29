import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/divergent-vol.json'

const pct = (value: number): string => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`
const pct1 = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}%`
const pts = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`
const yes = (ok: boolean): string => (ok ? '过' : '不过')

const row = (id: string) => data.rows.find(r => r.id === id)!
const c1 = row('C1')
const c2 = row('C2')
const v22 = row('V22')
const m13 = row('M13')
const bh = row('BH')
const g1 = data.gates.C1
const g2 = data.gates.C2
const x5 = data.explore.find(x => x.id === 'X5')!
const silverNoBorrow = data.explore.find(x => x.id === 'X2_S70X30')!
const daily = (id: string) => data.exploreDaily.find(x => x.id === id)!
const vtAll = daily('a_all')
const vtAsym = daily('b_asym')
const vtBase = daily('base_v22')
const badWindow = data.windows.find(w => w.start === '2002-05')!

type GateId = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'G8' | 'G9'
const GATES: { id: GateId; label: string; c1: string; c2: string }[] = [
  { id: 'G1', label: '年化高于持有标普且回撤更浅（月度、日收盘）', c1: `${pct(c1.cagr)} 对 ${pct(bh.cagr)}`, c2: `${pct(c2.cagr)} 对 ${pct(bh.cagr)}` },
  { id: 'G2', label: '年化高于现行 v2.2', c1: `${pts(g1.delta)}（借款利差 3%：${pts(g1.deltaStress)}）`, c2: pts(g2.delta) },
  { id: 'G3', label: '最大回撤不比 v2.2 深超过 2 个百分点', c1: `${pct(c1.mdd)} 对 ${pct(v22.mdd)}`, c2: `${pct(c2.mdd)} 对 ${pct(v22.mdd)}` },
  { id: 'G4', label: '1973–1999、2000–2026 两段都多赚', c1: `${pts(g1.h1)} / ${pts(g1.h2)}`, c2: `${pts(g2.h1)} / ${pts(g2.h2)}` },
  { id: 'G5', label: '晚一个月 / 晚 5 个交易日执行', c1: `${pts(g1.lateMonth)} / ${pts(g1.late5Days)}`, c2: `${pts(g2.lateMonth)} / ${pts(g2.late5Days)}` },
  { id: 'G6', label: '时点安慰剂（循环平移，Holm 校正 ≤ 0.10）', c1: `p ${g1.p.toFixed(3)}，校正后 ${g1.holm.toFixed(3)}`, c2: `p ${g2.p.toFixed(3)}，校正后 ${g2.holm.toFixed(3)}` },
  { id: 'G7', label: '去掉贡献最大的一段', c1: `${g1.topWindow[0]} 起那段去掉后 ${pts(g1.withoutTop)}`, c2: `${g2.topWindow[0]} 起那段去掉后 ${pts(g2.withoutTop)}` },
  { id: 'G8', label: '独立窗口至少 8 个', c1: `${g1.windows} 个`, c2: `${g2.windows} 个` },
  { id: 'G9', label: '胜过同平均仓位的恒定标普', c1: `${g1.K} 倍恒定：${pct(g1.kCagr)} / ${pct(g1.kMdd)}`, c2: `${g2.K} 倍恒定：${pct(g2.kCagr)} / ${pct(g2.kMdd)}` },
]

export default function DivergentVolStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-divergent-vol" aria-labelledby="lab-divergent-vol-title" data-testid="lab-divergent-vol">
      <p className="lab-status">{data.date} · {data.id} · 发散再研究 · 不通过</p>
      <h3 id="lab-divergent-vol-title">恐慌消退后再加仓：1.3 倍标普或满仓纳指（波动、仓位与杠杆一起重看）</h3>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-divergent-vol-answer">
          发散后没有找到能确认的更好写法。重看波动率目标、加杠杆、白银替代等研究后，最有道理的改法是：恐慌和深跌之后，等波动从高点回落 40%、标普站回十个月均线，再加仓半年。
          加到 1.3 倍标普年化 {pct(c1.cagr)}、最大回撤 {pct(c1.mdd)}；不借钱、满仓纳指 {pct(c2.cagr)} / {pct(c2.mdd)}；持有标普 {pct(bh.cagr)} / {pct(bh.mdd)}，现行 v2.2 {pct(v22.cagr)} / {pct(v22.mdd)}。
          两种都比大盘多赚、少跌，但 2002 年 3 月的「消退 + 站回均线」是假底，之后半年标普又跌 {Math.abs(badWindow.spx).toFixed(1)}%，回撤比现行深约 16 个百分点，超过 2 个百分点的上限，按事先规则都不通过。
        </p>
      </div>
      <p className="ss-p" data-testid="lab-divergent-vol-scope">
        这是在已经反复用过的美国 1973–2026 年数据上做的证伪检验，最高只能判「历史未证伪」，不是样本外确认。预注册在计算前提交（{data.spec}），独立第二实现逐位一致。综合策略和说明书不变。
      </p>

      <h4 className="ss-h3">先诊断：每类研究擅长什么、死在哪里</h4>
      <ul className="ss-list">
        <li><strong>波动率目标</strong>擅长削急跌（2020 年按日回撤 −33% → −19%），但底部附近波动仍高，规则一直压着仓位，反弹拿得少。</li>
        <li><strong>加杠杆</strong>（深跌后 1.3 倍、金银比 + VIX 双高后 1.3 倍）都死在「信号后还要再跌」：信号出现在恐慌途中，不是恐慌结束后。</li>
        <li><strong>换资产比加借款有用</strong>：白银替代、管理期货卫星都在不加借款的情况下多赚，回撤不加深。</li>
      </ul>

      <h4 className="ss-h3">两个确认候选（{data.window[0]} 至 {data.window[1]}，月度）</h4>
      <TableWrap label="确认候选与对照的年化和回撤">
        <table className="cs-table" data-testid="lab-divergent-vol-main">
          <thead>
            <tr>
              <th scope="col">规则</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">月度最大回撤</th>
              <th scope="col" className="num">日收盘最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
            </tr>
          </thead>
          <tbody>
            {[c1, c2, v22, m13, bh].map(r => (
              <tr key={r.id}>
                <th scope="row">{r.name}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.dailyMdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{(r.avgExposure * 100).toFixed(0)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        信号：近 6 个月波动处在自身十年最高 10%，且标普曾比一年高点低 15% 以上；月末 20 日波动已比这 6 个月的最高值低 40%，且收盘站上十个月均线。信号月后第 2 到第 7 个月加仓，共 {data.signal.windows} 段、{data.signal.windowMonths} 个月。
        C1 借 0.3 倍（按国库券 + 1.5% 计息）；C2 不借钱，股票部分全部换成纳斯达克综合指数，股息不计。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-divergent-vol-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 · 1.3 倍标普</th>
              <th scope="col">C2 · 满仓纳指</th>
            </tr>
          </thead>
          <tbody>
            {GATES.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.label}</th>
                <td>{yes(g1[g.id])}：{g.c1}</td>
                <td>{yes(g2[g.id])}：{g.c2}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">结论</th>
              <td><strong>{data.verdict.C1.label}</strong>（{data.verdict.C1.failed.join('、')}）</td>
              <td><strong>{data.verdict.C2.label}</strong>（{data.verdict.C2.failed.join('、')}）</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">和 M13（v2.2 × 1.3，说明书不采用）比：C1 年化 {pts(g1.vsM13)}、回撤深 {Math.abs(g1.mddVsM13).toFixed(1)} 个百分点；C2 年化 {pts(g2.vsM13)}、回撤深 {Math.abs(g2.mddVsM13).toFixed(1)} 个百分点。</p>

      <h4 className="ss-h3">逐段看：{data.windowWins.n} 段里 C1 赢 {data.windowWins.C1} 段、C2 赢 {data.windowWins.C2} 段，输的那段很重</h4>
      <TableWrap label="每个加仓窗口的结果">
        <table className="cs-table" data-testid="lab-divergent-vol-windows">
          <thead>
            <tr>
              <th scope="col">窗口</th>
              <th scope="col" className="num">标普</th>
              <th scope="col" className="num">纳指</th>
              <th scope="col" className="num">C1 比 v2.2</th>
              <th scope="col" className="num">C2 比 v2.2</th>
            </tr>
          </thead>
          <tbody>
            {data.windows.map(w => (
              <tr key={w.start}>
                <th scope="row">{w.start} 至 {w.end}</th>
                <td className="num">{pct1(w.spx)}</td>
                <td className="num">{pct1(w.nasdaq)}</td>
                <td className="num">{pct1(w.c1VsV22)}</td>
                <td className="num">{pct1(w.c2VsV22)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">等消退真的比在恐慌峰值加好吗</h4>
      <TableWrap label="同样 1.3 倍、不同时点">
        <table className="cs-table" data-testid="lab-divergent-vol-key">
          <thead>
            <tr>
              <th scope="col">什么时候加</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">月度最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {(['PD', 'PDF', 'S'] as const).map(k => (
              <tr key={k}>
                <th scope="row">{data.key[k].label}</th>
                <td className="num">{pct(data.key[k].cagr)}</td>
                <td className="num">{pct(data.key[k].mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">在恐慌峰值加收益最高，但回撤几乎和持有一样深；只等波动回落几乎没帮上忙，真正削回撤的是「站回均线」，可它在 2002 年也给了假信号。</p>

      <h4 className="ss-h3">探索（不能据此采用）</h4>
      <ul className="ss-list" data-testid="lab-divergent-vol-explore">
        <li>
          <strong>金银比双高 + 等消退、站回均线</strong>：年化 {pct(x5.cagr)}、回撤 {pct(x5.mdd)}，是唯一既胜过大盘、回撤又在 v2.2 两个百分点内的格子。
          但它和之前三轮金银比研究共用同一批窗口，还有一段窗口恰好在 1987 年股灾前一个月结束，只能当成以后前推的线索。
        </li>
        <li>
          <strong>只在波动上升时降仓</strong>：全时段波动目标年化 {pct(vtAll.cagr)}、回撤 {pct(vtAll.mdd)}；只在波动上升时降仓 {pct(vtAsym.cagr)} / {pct(vtAsym.mdd)}（同口径 v2.2 {pct(vtBase.cagr)} / {pct(vtBase.mdd)}）。
          一半的收益代价来自波动回落时还压着仓位；但年化仍低于 v2.2。
        </li>
        <li>
          <strong>不借钱的白银替代</strong>：同样的窗口改成 0.7 标普 + 0.3 白银，年化 {pct(silverNoBorrow.cagr)}、回撤 {pct(silverNoBorrow.mdd)}，比 1.3 倍标普浅约 10 个百分点（2002 年那段白银只跌约 4%）。
        </li>
        <li>阶梯加仓、回撤 × 估值打分、期限结构转正、VVIX 回落、罗素 2000 替代纳指都没有更好；期限结构和 VVIX 只有 2006 年以后的数据。</li>
      </ul>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-divergent-vol-grid">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">月度最大回撤</th>
              <th scope="col" className="num">比 v2.2 多赚（百分点）</th>
              <th scope="col">区间</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.id}>
                <th scope="row">{x.label}</th>
                <td className="num">{pct(x.cagr)}</td>
                <td className="num">{pct(x.mdd)}</td>
                <td className="num">{pts(x.deltaV22)}</td>
                <td>{x.period}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        局限：美国 1973–2026 年已用过 90 次以上；深跌和趋势两个条件是看过信号计数后加的；月度口径用月均价，回撤偏浅；纳指、罗素不计股息；未计税。
        完整记录见 docs/research/divergent-vol-2026-11-30/（IDEAS、SPEC、RESULTS）。
      </p>
    </article>
  )
}
