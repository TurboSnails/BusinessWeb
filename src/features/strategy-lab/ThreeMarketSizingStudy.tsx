import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/three-market-sizing.json'
import RecheckNote from './RecheckNote'

/** L-117 三地分仓位：A 股、港股用本地估值 / 趋势 / 资金面 + 美国 v2.2 四张票定仓位（人民币计）。数字来自 docs/research/three-market-sizing-2026-12-01/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%`
const m = data.main
const [w0, w1] = data.window
const g1 = data.gates.C1
const g2 = data.gates.C2
const rep = data.report

interface Stat { cagr: number; mdd: number; sharpe: number }
const MAIN_ROWS: Array<{ key: string; label: string; s: Stat }> = [
  { key: 'C1', label: `C1 有几张票有利就拿几成（防守型；平均 A 股 ${g1.avgA}% / 港股 ${g1.avgH}%）`, s: m.C1 },
  { key: 'C2', label: `C2 至少两张票有利就满仓，否则清仓（防守型；平均 ${g2.avgA}% / ${g2.avgH}%）`, s: m.C2 },
  { key: 'B', label: '对照：美股 43% / A 股 36% / 港股 21% 固定，每月调回', s: m.B },
  { key: 'K1', label: `　参照：A 股、港股固定只拿 ${g1.avgA}% / ${g1.avgH}%（C1 的平均仓位）`, s: m.K1 },
  { key: 'US', label: '　一直持有标普 500（含股息、换成人民币）', s: m.US },
  { key: 'A', label: '　一直持有沪深 300（含股息）', s: m.A },
  { key: 'H', label: '　一直持有恒生指数（含股息、换成人民币）', s: m.H },
]

function GateTable({ cand, title, testId }: { cand: 'C1' | 'C2'; title: string; testId: string }): JSX.Element {
  return (
    <TableWrap label={`${title}逐条门槛`}>
      <table className="cs-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">{title}</th>
            <th scope="col">结果</th>
            <th scope="col">数字</th>
          </tr>
        </thead>
        <tbody>
          {data.gates[cand].rows.map(r => (
            <tr key={r.id}>
              <th scope="row">{r.id} {r.label}</th>
              <td>{r.pass ? '过' : '不过'}</td>
              <td>{r.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}

export default function ThreeMarketSizingStudy(): JSX.Element {
  const r15 = data.recent[0]
  return (
    <article className="ss-section lab-study" id="lab-three-market-sizing" aria-labelledby="lab-three-market-sizing-title" data-testid="lab-three-market-sizing">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {g1.verdict}、C2 {g2.verdict}
      </p>
      <h3 id="lab-three-market-sizing-title">A 股、港股各看自己的估值、趋势、资金面，再参考美国宏观来定仓位，三地组合能不能明显少亏？</h3>
      <RecheckNote id="L-117" />

      <div className="ss-cover lab-answer" data-testid="lab-three-market-sizing-answer">
        <p className="ss-cover__summary">
          <strong>能少亏，年化差不多：C1「有几张票有利就拿几成」历史上没被推翻；C2「多数票全进全出」不通过。</strong>
          以人民币计，{w0} 至 {w1} C1 年化 {pct(m.C1.cagr)}、最大回撤 {pct(m.C1.mdd)}，固定比例对照 {pct(m.B.cagr)} / {pct(m.B.mdd)}，
          回撤浅约 {(m.C1.mdd - m.B.mdd).toFixed(0)} 个百分点。但余量很薄：只比「一直只拿平均仓位」多赚 {(m.C1.cagr - m.K1.cagr).toFixed(2)} 个百分点，
          好处大半来自 2008 年；2015 年起回撤只浅 {(r15.C1.mdd - r15.B.mdd).toFixed(1)} 个百分点、年化还少 {(r15.B.cagr - r15.C1.cagr).toFixed(2)}。
          C2 几乎从不离场（平均 {g2.avgA}% / {g2.avgH}%），回撤 {pct(m.C2.mdd)}，等于没有规则。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：现在的仓位信号（宏观攻守、市场雷达）全是美国数据，只管组合里美股那 43%；A 股 36%、港股 21% 一直满仓。
        学术研究里，单个估值或趋势指标择时样本外都偏弱（Asness 等 2017；Goyal 等 2024），几个指标等权合在一起更稳（Rapach 等 2010），美国股市对其他市场有领先作用（Rapach 等 2013）。
        <strong>怎么测</strong>：A 股、港股各用四张票——本地估值（PE 在近 10 年的分位到 80% 以上算偏贵）、本地趋势（跌破 10 个月均线）、本地资金面（短端利率 3 个月升 1 个百分点以上）、
        美国宏观（v2.2 处于偏防守或防守）。C1 有几张票有利就拿几成（0 到 100%，每档 25%），C2 至少两张有利就满仓、否则清仓；不用的仓位放人民币现金，美股 43% 不动。
        基金费、调仓成本、汇率都算进去；规则与门槛在算任何组合收益之前写定并单独提交。
      </p>

      <h4 className="ss-h3">主要数字（{w0} 至 {w1}，{data.months} 个月；起点由 A 股估值数据决定）</h4>
      <TableWrap label="候选与对照对比">
        <table className="cs-table" data-testid="lab-three-market-sizing-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <GateTable cand="C1" title="C1 按票数拿几成（防守型）" testId="lab-three-market-sizing-gates-c1" />
      <GateTable cand="C2" title="C2 多数票全进全出（防守型）" testId="lab-three-market-sizing-gates-c2" />
      <p className="ss-p">
        时点检验的校正只算了本研究两个写法。按登记簿规则，同一个月里跨市场的确认检验要合并校正：累计 3 个时校正后 {data.holm.x3.toFixed(3)} 仍过，累计 4 个时 {data.holm.x4.toFixed(3)} 就不过。
      </p>

      <h4 className="ss-h3">最近还有效吗</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-three-market-sizing-recent">
          <thead>
            <tr>
              <th scope="col">起点（至 2026-10）</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">固定比例</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}（年化 / 回撤）</th>
                <td className="num">{pct(r.C1.cagr)} / {pct(r.C1.mdd)}</td>
                <td className="num">{pct(r.C2.cagr)} / {pct(r.C2.mdd)}</td>
                <td className="num">{pct(r.B.cagr)} / {pct(r.B.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">近几年是「少亏一点、也少赚一点」：A 股、港股反弹时 C1 常只拿五到七成。</p>

      <h4 className="ss-h3">逐年看</h4>
      <TableWrap label="逐年收益">
        <table className="cs-table" data-testid="lab-three-market-sizing-years">
          <thead>
            <tr>
              <th scope="col">年份</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">固定比例</th>
            </tr>
          </thead>
          <tbody>
            {data.years.map(y => (
              <tr key={y.year}>
                <th scope="row">{y.year}</th>
                <td className="num">{pct1(y.C1)}</td>
                <td className="num">{pct1(y.C2)}</td>
                <td className="num">{pct1(y.B)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">放到实际组合里</h4>
      <ul className="ss-list" data-testid="lab-three-market-sizing-report">
        <li>美股也照现行宏观攻守降档（最接近现在的做法）：固定比例 {pct(rep.p2.B.cagr)} / {pct(rep.p2.B.mdd)}，A 股、港股再加 C1 后 {pct(rep.p2.C1.cagr)} / {pct(rep.p2.C1.mdd)}。</li>
        <li>股票只占 35%、其余上证国债：固定比例回撤 {pct(rep.p3.B.mdd)}，加 C1 后 {pct(rep.p3.C1.mdd)}；年化 {pct(rep.p3.B.cagr)} 对 {pct(rep.p3.C1.cagr)}。</li>
        <li>按每天收盘算回撤：固定比例 {pct(rep.daily.B)}，C1 {pct(rep.daily.C1)}。</li>
        <li>从 2005 年算起（A 股估值票前两年缺读数）：固定比例 {pct(rep.p1.B.cagr)} / {pct(rep.p1.B.mdd)}，C1 {pct(rep.p1.C1.cagr)} / {pct(rep.p1.C1.mdd)}。</li>
      </ul>

      <h4 className="ss-h3">探索（只看看，不能采用）</h4>
      <TableWrap label="探索写法">
        <table className="cs-table" data-testid="lab-three-market-sizing-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.id}>
                <th scope="row">{x.label}</th>
                <td className="num">{pct(x.cagr)}</td>
                <td className="num">{pct(x.mdd)}</td>
                <td className="num">{x.sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        单看趋势或单看美国宏观都比四票合成更好，估值、资金面单独几乎没用——但这是看了结果才知道的，港股单用趋势此前已检验不胜「固定少拿点」（L-083），不能据此改规则。
      </p>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>余量很薄：年化只比对照多 {(m.C1.cagr - m.B.cagr).toFixed(2)}、比平均仓位恒定多 {(m.C1.cagr - m.K1.cagr).toFixed(2)} 个百分点；去掉 2008 年那段下跌后回撤只浅约 3 个百分点。</li>
        <li>数据都被站内看过，只能算「历史上没被推翻」，不是样本外确认；不改综合策略、不改说明书，月度前推已登记，满 36 个有效冻结月才判定。</li>
        <li>A 股估值用乐咕 PE，换中证官网 PE 以前的研究结论会变；港股 PE 来自亿牛，计算方法未公开；按月末算，月内真实回撤更深。</li>
        <li>港股通红利税、场内基金折溢价都没扣（对照与候选同受影响）。第二实现独立重算 {data.replication.n} 个数字完全一致。</li>
      </ul>
    </article>
  )
}
