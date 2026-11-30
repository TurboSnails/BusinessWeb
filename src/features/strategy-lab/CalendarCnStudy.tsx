import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/calendar-cn.json'

/** L-096 日历效应在 A 股作仓位规则（五月卖出半仓、春节前后换小盘）。数字来自 docs/research/calendar-cn-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const row = (key: string) => data.main.find(r => r.key === key)!
const H = row('H')
const C1 = row('C1')
const Bavg = row('Bavg')
const C2 = row('C2')
const r6 = data.periods.find(p => p.key === 'r6')!
const y2020 = data.periods.find(p => p.key === 'y2020')!
const e5a = data.explore.find(e => e.key === 'E5a')!

export default function CalendarCnStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-calendar-cn" aria-labelledby="lab-calendar-cn-title" data-testid="lab-calendar-cn">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2}（页面按不通过显示） · 不改仓位规则
      </p>
      <h3 id="lab-calendar-cn-title">A 股日历效应：五月卖出半仓、春节前后换小盘</h3>

      <div className="ss-cover lab-answer" data-testid="lab-calendar-cn-answer">
        <p className="ss-cover__summary">
          <strong>有一条防守写法在历史上站得住，但证据偏弱。</strong>「五月卖出」——每年 5 到 10 月沪深 300 只拿一半、其余月份满仓：
          {data.window.start.slice(0, 4)} 年以来年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，一直持有是 {pct(H.cagr)} / {pct(H.mdd)}，
          一直拿同样多的平均仓位（{Math.round((C1.avgPos ?? 0) * 100)}%）只有 {pct(Bavg.cagr)}。全部门槛都过，判「{data.verdict.C1}」。
          但好处主要来自 2008 年下半年和 2015 年股灾恰好在夏天；冬夏收益差在统计上不显著，2016 年以后年化略低于持有。
          另一条「春节前后各 3 个交易日把沪深 300 换成中证 1000」年化 {pct(C2.cagr)}，比持有多 {pts(C2.cagr - H.cagr)} 个百分点，
          只差成本翻倍这一条没过，判「{data.verdict.C2}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么这样测</strong>：先读论文，只用论文写死的月份和窗口，不看了各月收益再挑。「五月卖出」是全球证据最多的日历效应（37 国、109 个市场、发表后仍成立），
        但在 A 股从来没被证实（上证综指的冬夏差 t 只有 1.00）；春节节前效应是中国特有、论文最多的一个，散户多的小盘股更强。
        「四月年报季小盘暴雷」「两会行情」只有券商统计、没有论文，按规则只放探索。仓位只在 50% 与 100% 之间，或在两个指数之间切换，不借钱；每次换手按 0.1% 扣成本。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-calendar-cn-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
            </tr>
          </thead>
          <tbody>
            {data.main.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.kind}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{r.avgPos === null ? '—' : `${Math.round(r.avgPos * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">分段看，特别是最近</h4>
      <TableWrap label="分段年化与最大回撤">
        <table className="cs-table" data-testid="lab-calendar-cn-periods">
          <thead>
            <tr>
              <th scope="col">时间段</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">C1 五月卖出</th>
              <th scope="col" className="num">C2 春节换小盘</th>
            </tr>
          </thead>
          <tbody>
            {data.periods.map(p => (
              <tr key={p.key}>
                <th scope="row">{p.label}</th>
                <td className="num">{pct(p.H.cagr)} / {pct(p.H.mdd)}</td>
                <td className="num">{pct(p.C1.cagr)} / {pct(p.C1.mdd)}</td>
                <td className="num">{pct(p.C2.cagr)} / {pct(p.C2.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        每格是「年化 / 最大回撤」。2015 年起 C1 年化 {pct(r6.C1.cagr)} 对持有 {pct(r6.H.cagr)}，回撤 {pct(r6.C1.mdd)} 对 {pct(r6.H.mdd)}；
        但 2020 年起年化 {pct(y2020.C1.cagr)} 对 {pct(y2020.H.cagr)}——2024 年 9 月底以后的暴涨落在夏季末，半仓少赚了。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-calendar-cn-gates">
          <thead>
            <tr>
              <th scope="col">C1 防守型（回撤要明显浅，年化差不多）</th>
              <th scope="col">C2 进攻型（年化要明显高，回撤差不多）</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.C1.map((a, i) => {
              const b = data.gates.C2[i]
              return (
                <tr key={a.id}>
                  <td>{a.id} {a.label}：{a.pass ? '过' : '不过'}，{a.text}</td>
                  <td>{b.id} {b.label}：{b.pass ? '过' : '不过'}，{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：一半时间半仓，回撤本来就会变浅——把 6 个半仓月份随便挑，924 种挑法的回撤中位数也有 {pct1(data.seasonal.medianMdd)}。
        所以关键是 R3：5–10 月在 924 种里排第 {data.seasonal.r3Rank} 名，刚好进前 10%。
        冬半年月均超额 {pct(data.seasonal.winter300)}、夏半年 {pct(data.seasonal.summer300)}，差别的 t 值只有 {data.seasonal.t300.toFixed(2)}（2015 年起 {data.seasonal.t300r6.toFixed(2)}），不显著。
      </p>

      <h4 className="ss-h3">四次大跌里 C1 各少亏多少</h4>
      <TableWrap label="大跌段">
        <table className="cs-table" data-testid="lab-calendar-cn-crisis">
          <thead>
            <tr>
              <th scope="col">大跌段</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">C1</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.peak}>
                <th scope="row">{c.peak.slice(0, 7)} 至 {c.trough.slice(0, 7)}</th>
                <td className="num">{pct1(c.H)}</td>
                <td className="num">{pct1(c.C1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">2016 年 1 月熔断、2024 年 1 月小盘暴跌都在冬季，C1 照样满仓。下一次大跌如果落在冬天，这条规则一点忙也帮不上。</p>

      <h4 className="ss-h3">春节换小盘：好处在节后，不在节前</h4>
      <ul className="ss-list" data-testid="lab-calendar-cn-cny">
        <li>{data.cny.years} 个春节里有 {data.cny.positive} 次中证 1000 在这 6 天跑赢沪深 300，平均多 {pct(data.cny.meanDiff)}；差得最多的是 {data.cny.best.map(b => `${b.year} 年（${pts(b.diff)}%）`).join('、')}。</li>
        <li>和其他日子比，节前 3 天沪深 300 每天多涨 {pct(data.cny.pre300)}、中证 1000 多 {pct(data.cny.pre1000)}，两者差不多；节后 3 天沪深 300 只多 {pct(data.cny.post300)}，中证 1000 多 {pct(data.cny.post1000)}（t {data.cny.post1000t.toFixed(2)}）。只在节前换仓（探索 E5a）扣完成本几乎没有增量（年化 {pts(e5a.dCagr)}）。</li>
        <li>论文说节前最强，这里节后更强，可能是节后散户回流，也可能是 2024 年政策托底这类巧合；而且换来换去一年成本约 0.4%，成本翻倍后增量刚好掉到 2 个百分点以下。</li>
      </ul>

      <h4 className="ss-h3">分开报告：中证 500、中证 1000（不判定）</h4>
      <TableWrap label="其他标的">
        <table className="cs-table" data-testid="lab-calendar-cn-others">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化（持有）</th>
              <th scope="col" className="num">最大回撤（持有）</th>
              <th scope="col" className="num">2015 年起年化（持有）</th>
              <th scope="col" className="num">2020 年起年化（持有）</th>
            </tr>
          </thead>
          <tbody>
            {data.others.map(o => (
              <tr key={o.key}>
                <th scope="row">{o.label}</th>
                <td className="num">{pct(o.cagr)}（{pct(o.hCagr)}）</td>
                <td className="num">{pct(o.mdd)}（{pct(o.hMdd)}）</td>
                <td className="num">{pct(o.r6Cagr)}（{pct(o.r6H)}）</td>
                <td className="num">{pct(o.y2020Cagr)}（{pct(o.y2020H)}）</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：15 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-calendar-cn-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">比持有：年化 / 回撤</th>
              <th scope="col" className="num">2015 年起年化差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.key}>
                <th scope="row">{e.id} {e.label}</th>
                <td className="num">{pct(e.cagr)}</td>
                <td className="num">{pct(e.mdd)}</td>
                <td className="num">{pts(e.dCagr)} / {pts(e.dMdd)}</td>
                <td className="num">{pts(e.dCagrR6)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>四月年报季</strong>：沪深 300 的 4 月其实是涨得第二多的月份，四月半仓反而少赚；中证 1000 在 4 月最后 10 个交易日每天少涨 {pct(data.seasonal.april1000)}（t {data.seasonal.april1000t.toFixed(2)}），方向符合传言但不显著。</li>
        <li>「正月整月换小盘」「两会前后换小盘」看起来比 C2 好得多，但没有可靠论文，又是看过 2 月数字后的同族写法，只能当线索。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>A 股仓位规则不改</strong>。C1 是「历史未证伪」，不是样本外确认：这些指数被很多研究用过，2008、2015 两次大跌在夏季也是常识。下一步只能前推记录，由你决定。</li>
        <li><strong>事件太少</strong>：22 年只有 4 次大跌，回撤优势靠其中两三次的季节。</li>
        <li><strong>更早的数据也指向同一方向但不独立</strong>：上证综指（不含股息）{data.early.start.slice(0, 4)}–{data.early.end.slice(0, 4)} 年同样写法年化 {pct(data.early.c1)}、回撤 {pct(data.early.c1Mdd)}，持有 {pct(data.early.h)} / {pct(data.early.hMdd)}；这段与论文样本重叠。</li>
        <li>中证 1000 在 2014 年 10 月以前是指数公司事后回算的；发布以后 C2 仍然多赚。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/calendar-cn-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replication.fields} 个关键数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数、上海证券交易所（经东方财富）、全国银行间同业拆借中心（Shibor）。
      </p>
    </article>
  )
}
