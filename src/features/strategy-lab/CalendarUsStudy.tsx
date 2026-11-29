import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/calendar-us.json'

/** L-079 日历效应（万圣节 / 五月卖出）作 v2.2 仓位规则。数字来自 docs/research/calendar-us-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H, K1 } = data.main
const I = data.indep
type GateSet = typeof data.gates.main.C1

const MAIN_ROWS = [
  { key: 'C1', label: 'C1 夏季（5–10 月）降一档 · 防守型', s: C1 },
  { key: 'C2', label: 'C2 冬季（11–4 月）升一档 · 进攻型', s: C2 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]
const INDEP_ROWS = [
  { key: 'C1', label: '夏季 70%、冬季 85%（对应 C1）', s: I.C1 },
  { key: 'C2', label: '冬季 100%、夏季 85%（对应 C2）', s: I.C2 },
  { key: 'B', label: '一直 85%（代替现行）', s: I.B },
  { key: 'K1', label: '一直 77.5%（同样少持股票）', s: I.K1 },
  { key: 'H', label: '持有大盘', s: I.H },
]

function GateTable({ c1, c2, testId, label }: { c1: GateSet; c2: GateSet; testId: string; label: string }): JSX.Element {
  return (
    <TableWrap label={label}>
      <table className="cs-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">防守型（夏季降仓）</th>
            <th scope="col">进攻型（冬季加仓）</th>
          </tr>
        </thead>
        <tbody>
          {c1.rows.map((a, i) => {
            const b = c2.rows[i]
            return (
              <tr key={a.id}>
                <th scope="row">{i + 1}</th>
                <td>{a.label}：{a.pass ? '过' : '不过'}，{a.text}</td>
                <td>{b.label}：{b.pass ? '过' : '不过'}，{b.text}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableWrap>
  )
}

export default function CalendarUsStudy(): JSX.Element {
  const x2 = data.explore.find(r => r.id === 'X2')!
  const x1b = data.explore.find(r => r.id === 'X1b')!
  const x4a = data.x4.find(r => r.id === 'X4a')!
  return (
    <article className="ss-section lab-study" id="lab-calendar-us" aria-labelledby="lab-calendar-us-title" data-testid="lab-calendar-us">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改综合策略
      </p>
      <h3 id="lab-calendar-us-title">日历效应：「五月卖出」能不能加进综合策略（美股）</h3>

      <div className="ss-cover lab-answer" data-testid="lab-calendar-us-answer">
        <p className="ss-cover__summary">
          <strong>不能。两种写法都没过门槛，综合策略不改。</strong>在现行档位上「5–10 月降一档」，1973–2026 年最大回撤只从 {pct(B.mdd)} 变成 {pct(C1.mdd)}（要求浅 3 个百分点），
          年化 {pct(C1.cagr)} 对 {pct(B.cagr)}；「11–4 月升一档」年化 {pct(C2.cagr)}，只多 {pts(C2.cagr - B.cagr)} 个百分点（要求 1 个），回撤反而深到 {pct(C2.mdd)}。
          不过，「夏天少持股票」在 1871–1972 年的老数据里经受住了检验：一直 85% 的底仓夏季降到 70%，回撤 {pct(I.C1.mdd)} 对 {pct(I.B.mdd)}，年化只少 {pts(I.B.cagr - I.C1.cagr).replace('+', '')} 个百分点，
          换成其他任意 6 个月组合（共 924 种），5–10 月排第 {data.indepRank}。叠加不上去的原因是：现行最深的另一次回撤在 2020 年 1–3 月，那是冬天。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：先读文献——「五月卖出、万圣节回来」在 37 国（Bouman &amp; Jacobsen 2002）、发表后的 1998–2012 年（Andrade 等 2013）和英国 300 年数据（Zhang &amp; Jacobsen）里都出现过，
        最一致的是「5–10 月股票收益低、常不如现金」；但美国一国的证据有争议，有研究认为靠的是 1987 年 10 月这样的几个大跌月。事先选两个写法做确认：防守型 C1、进攻型 C2，
        各自按「一个有明显优势、另一个差不多」的门槛判断；1973 年前没有现行档位，就用一直 85% 的底仓在 1871–1972 年另做一遍，这一段本项目从没算过任何按月份分组的统计。
      </p>

      <h4 className="ss-h3">1973–2026 年：叠加在现行档位上</h4>
      <TableWrap label="确认候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-calendar-us-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票比例</th>
              <th scope="col" className="num">1999 年起年化</th>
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
                <td className="num">{r.s.avgEquity.toFixed(1)}%</td>
                <td className="num">{pct(r.s.postpub)}</td>
                <td className="num">{pct(r.s.post2010)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <GateTable c1={data.gates.main.C1} c2={data.gates.main.C2} testId="lab-calendar-us-gates" label="1973–2026 逐条门槛" />
      <ul className="ss-list">
        <li>
          <strong>防守型卡在 2020 年</strong>：现行最深的回撤在 1987 年 10 月，夏季降一档把那一段从 {pct(data.seg1987.B)} 降到 {pct(data.seg1987.C1)}；
          可是第二深的 2020 年 1–3 月跌在冬天，两者都是 {pct(data.seg2020.C1)}。只在夏天动手，回撤最多只能改善这么多。2008–09 年现行已在三成，也降不下去。
        </li>
        <li>
          <strong>换成别的 6 个月一样好</strong>：924 种组合里 5–10 月排第 {data.mainRank}，夏季降仓的时点在这段数据上没有信息。对照「把现行等比缩到同样平均仓位」（年化 {pct(K1.cagr)}、回撤 {pct(K1.mdd)}），夏季降仓年化稍高、回撤反而更深。
        </li>
        <li><strong>进攻型撞上 2008 年冬天</strong>：2008 年 11 月至 2009 年 2 月从三成升到五成，回撤多出 4 个百分点；时点安慰剂校正后 p 0.102，差一点到 0.10。</li>
      </ul>

      <h4 className="ss-h3">1871–1972 年：独立检验段（一直 85% 的底仓）</h4>
      <TableWrap label="独立段">
        <table className="cs-table" data-testid="lab-calendar-us-indep">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.indep[0]} 至 {data.window.indep[1]}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
            </tr>
          </thead>
          <tbody>
            {INDEP_ROWS.map(r => (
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
      <GateTable c1={data.gates.indep.C1} c2={data.gates.indep.C2} testId="lab-calendar-us-indep-gates" label="1871–1972 逐条门槛" />
      <p className="ss-p">
        防守写法八道门槛全过，15 段大跌段段少亏，去掉 1929–32 年仍成立；进攻写法年化只多 {pts(I.C2.cagr - I.B.cagr)} 个百分点，不够。
        按事先定的规则，这一段的通过<strong>不能替 1973 年后的叠加翻案</strong>：它说明「夏季降仓能少亏」在老数据里成立，但学术界已经看过含美国的长样本，只算弱证据。
      </p>

      <h4 className="ss-h3">冬夏差本身（持有大盘，每月比现金多赚多少）</h4>
      <TableWrap label="冬夏差">
        <table className="cs-table" data-testid="lab-calendar-us-seasons">
          <thead>
            <tr>
              <th scope="col">时期</th>
              <th scope="col" className="num">11–4 月</th>
              <th scope="col" className="num">5–10 月</th>
              <th scope="col" className="num">差</th>
              <th scope="col" className="num">t 值</th>
              <th scope="col" className="num">去掉一月后的差</th>
            </tr>
          </thead>
          <tbody>
            {data.seasons.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.winter)}</td>
                <td className="num">{pct(r.summer)}</td>
                <td className="num">{pct(r.diff)}</td>
                <td className="num">{r.t.toFixed(2)}</td>
                <td className="num">{pct(r.diffExJan)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        冬天确实平均更好，但没有一段在统计上站得住（t 都小于 2），1999 年后和 2010 年后差距明显缩小，符合「论文发表后效应变弱」的常见规律。老数据里夏季降仓能少亏，靠的是大跌更多落在 5–10 月，而不是夏天平均收益更低。
      </p>

      <h4 className="ss-h3">探索（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-calendar-us-explore">
          <thead>
            <tr>
              <th scope="col">写法（1973–2026，叠加在现行上）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">年化对现行</th>
              <th scope="col" className="num">回撤对现行</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pts(r.dB)}</td>
                <td className="num">{pts(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>夏季减得越狠（封顶 50%：{pct(x1b.cagr)} / {pct(x1b.mdd)}），年化掉得越多，回撤停在 2020 年那一段不动；冬季补满（X2）年化 {pct(x2.cagr)}，但回撤 {pct(x2.mdd)}。</li>
        <li data-testid="lab-calendar-us-x4">
          原始万圣节（持有标普，冬季满仓、夏季全现金）：1973–2026 年 {pct(x4a.main.cagr)} / {pct(x4a.main.mdd)}，持有 {pct(data.hold.main.cagr)} / {pct(data.hold.main.mdd)}；
          1999 年后 {pct(x4a.postpub.cagr)} 对 {pct(data.hold.postpub.cagr)}；1871–1972 年 {pct(x4a.indep.cagr)} / {pct(x4a.indep.mdd)} 对 {pct(data.hold.indep.cagr)} / {pct(data.hold.indep.mdd)}。回撤少一半，年化少 1.3–2.2 个百分点。
        </li>
        <li data-testid="lab-calendar-us-tom">
          月末月初（只在每月最后 1 天和头 3 天持股，占 {data.tom.dayShare}% 的交易日）：1926–1972 年 {pct(data.tom.pre.X6a.cagr)}、日度回撤 {pct(data.tom.pre.X6a.mdd)}，
          持有 {pct(data.tom.pre.H.cagr)} / {pct(data.tom.pre.H.mdd)}，惊人地强；1973 年后只有 {pct(data.tom.main.X6a.cagr)}，持有 {pct(data.tom.main.H.cagr)}——效应在老数据里最强、近 50 年明显衰减，按日进出的成本也不低。
        </li>
        <li>议息前漂移没有回测：同行研究已记录它在 2016 年后基本消失。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改，不建前推</strong>。两个确认候选都「不通过」；90 天内（至 2027-02-28）不在同一批美国数据上换月份、换降幅重试。</li>
        <li><strong>季节性补的是现行已经补过的地方</strong>：现行在长熊市里已降到三成，夏季再降无处可降；剩下的急跌（2020 年）在冬天。</li>
        <li><strong>口径</strong>：月末收益，看不到月内回撤；1926 年前用席勒月均价，冬夏分界比月末口径早约半个月；1871–1972 年没有现行档位，用一直 85% 代替；1973–2026 年的数据都已反复用过，最高只能判「历史未证伪」。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/calendar-us-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replicationN} 个数字与安慰剂，与主实现一致（最大差 {data.replicationMaxDiff.toExponential(1)}）。
        数据：Kenneth R. French Data Library；Robert Shiller；NBER Macrohistory。
      </p>
    </article>
  )
}
