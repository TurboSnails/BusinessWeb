import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/sell-in-may-intl.json'

/** L-104「五月卖出半仓」多市场确认（20 个本项目从未按国家用过的市场）。数字来自 docs/research/sell-in-may-intl-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const row = (key: string) => data.main.find(r => r.key === key)!
const per = (key: string) => data.periods.find(p => p.key === key)!
const H = row('H')
const C1 = row('C1')
const Bavg = row('Bavg')
const p2012 = per('from2012_05')
const p2015 = per('from2015')
const p2020 = per('from2020')
const p2023 = per('from2023')
const local = data.sensitivity.find(s => s.key === 'LOCAL')!
const strd = data.sensitivity.find(s => s.key === 'STRD')!
const missed = data.markets.filter(m => !(m.D1 && m.D2 && m.D3))

export default function SellInMayIntlStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-sell-in-may-intl" aria-labelledby="lab-sell-in-may-intl-title" data-testid="lab-sell-in-may-intl">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.verdict.C1}、C2 {data.verdict.C2} · 不改仓位规则，不改 L-096 的结论
      </p>
      <h3 id="lab-sell-in-may-intl-title">「五月卖出半仓」换 20 个没用过的市场再测一次</h3>

      <div className="ss-cover lab-answer" data-testid="lab-sell-in-may-intl-answer">
        <p className="ss-cover__summary">
          <strong>跨市场看，「5–10 月只拿一半」普遍成立，但作用主要是「夏天本来就不怎么赚钱」，不是「每次大跌都躲开」。</strong>
          在本站从没按国家用过的 20 个市场（韩国、台湾、新加坡、巴西、墨西哥、南非、土耳其、奥地利、爱尔兰等），{data.window.start.slice(0, 4)} 年至 {data.window.end.slice(0, 4)} 年，
          {data.count} 个市场同时做到「回撤浅 10 个百分点以上、年化不比持有少 1 个百分点、还胜过一直拿 75% 仓位」；把半仓月份随便换成别的 6 个月，平均只有 {data.r3.c2Median} 个市场做到，
          924 种挑法里只有 {data.r3.c2Ge} 种能达到 {data.count} 个——判「{data.verdict.C2}」。
          20 个市场等权一起做：年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}，一直持有是 {pct(H.cagr)} / {pct(H.mdd)}，一直拿 75% 仓位是 {pct(Bavg.cagr)} / {pct(Bavg.mdd)}；
          但只看回撤，5–10 月在 924 种挑法里排第 {data.r3.c1Rank} 名（p {data.r3.c1P.toFixed(2)}），没过安慰剂这一条，判「{data.verdict.C1}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么这样测</strong>：A 股那条「五月卖出半仓」（L-096）门槛全过但证据偏弱；美股、港股、A 股都已经看过，不能再拿来确认。
        所以按 1990 年代末那篇原始论文（Bouman 和 Jacobsen，2002 年发表）的 37 个市场，去掉本站用过的 16 个和数据中断的俄罗斯，剩下 20 个全部纳入，一个不挑。
        写法和 A 股完全一样：5–10 月一半股票一半现金、11–4 月满仓，月末调整，每次换手扣 0.1%。用 MSCI 含股息的美元指数、现金拿美国 3 个月国库券（很多市场查不到免费的本地利率，
        土耳其、阿根廷的本币收益又被通胀扭曲）。整段数据都在论文发表之后；2012 年 5 月以后连跟进的论文也没看过。
      </p>

      <h4 className="ss-h3">20 个市场等权一起做（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-main">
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
                <td className="num">{`${Math.round(r.avgPos * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">分段看，特别是最近</h4>
      <TableWrap label="分段">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-periods">
          <thead>
            <tr>
              <th scope="col">时间段</th>
              <th scope="col" className="num">持有（年化 / 回撤）</th>
              <th scope="col" className="num">C1（年化 / 回撤）</th>
              <th scope="col" className="num">回撤更浅且年化差 ≥ −2 的市场</th>
            </tr>
          </thead>
          <tbody>
            {data.periods.map(p => (
              <tr key={p.key}>
                <th scope="row">{p.label}</th>
                <td className="num">{pct(p.H.cagr)} / {pct(p.H.mdd)}</td>
                <td className="num">{pct(p.C1.cagr)} / {pct(p.C1.mdd)}</td>
                <td className="num">{p.count} / 20</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        2012 年 5 月以后（所有论文都没看过）等权年化 {pct(p2012.C1.cagr)} 对持有 {pct(p2012.H.cagr)}，{p2012.count} 个市场仍然回撤更浅；2015 年起 {pct(p2015.C1.cagr)} 对 {pct(p2015.H.cagr)}。
        但 2020 年起年化 {pct(p2020.C1.cagr)} 对 {pct(p2020.H.cagr)}、2023 年起 {pct(p2023.C1.cagr)} 对 {pct(p2023.H.cagr)}，都略输——2020 年 2–3 月的新冠暴跌在冬半年，半仓帮不上忙，2020 年起两者回撤一样深。
      </p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="C1 门槛">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-gates-c1">
          <thead>
            <tr>
              <th scope="col">C1 等权组合（防守型：回撤要明显浅，年化差不多）</th>
              <th scope="col">结果</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.C1.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.id} {g.label}</th>
                <td>{g.pass ? '过' : '不过'}，{g.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <TableWrap label="C2 门槛">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-gates-c2">
          <thead>
            <tr>
              <th scope="col">C2 逐个市场数（防守型：至少 {data.X} / 20 个市场达标）</th>
              <th scope="col">结果</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.C2.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.id} {g.label}</th>
                <td>{g.pass ? '过' : '不过'}，{g.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：一半时间半仓，回撤本来就会变浅（一直拿 75% 也浅 {pts(Bavg.mdd - H.mdd)} 个百分点），所以真正检验季节的是「胜过 75% 仓位」和「随便换 6 个月比一比」。
        换月份时 20 个市场用同一组月份，保留「全球一起跌」的同步性。按年化，5–10 月在 924 种里排第 {data.r3.annRank} 名；按等权回撤只排第 {data.r3.c1Rank} 名（中位数 {pct1(data.r3.c1MedianMdd)}）——
        2008 年那次全球大跌从 2007 年 11 月一直跌到 2009 年 2 月，跨冬夏两季，把 1、2 月也半仓的挑法回撤更浅。
        等权月均超额：冬半年 {pct(data.season.full.winter)}、夏半年 {pct(data.season.full.summer)}（t {data.season.full.t.toFixed(2)}）；2012-05 起 {pct(data.season.from2012_05.winter)} / {pct(data.season.from2012_05.summer)}（t {data.season.from2012_05.t.toFixed(2)}）。
      </p>

      <h4 className="ss-h3">逐个市场</h4>
      <TableWrap label="逐个市场">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-markets">
          <thead>
            <tr>
              <th scope="col">市场</th>
              <th scope="col" className="num">持有 年化 / 回撤</th>
              <th scope="col" className="num">五月卖出半仓 年化 / 回撤</th>
              <th scope="col" className="num">75% 仓位 年化</th>
              <th scope="col" className="num">冬−夏月均差（t）</th>
              <th scope="col">D1–D3</th>
            </tr>
          </thead>
          <tbody>
            {data.markets.map(m => (
              <tr key={m.key}>
                <th scope="row">{m.zh}（{m.class}）</th>
                <td className="num">{pct(m.hCagr)} / {pct1(m.hMdd)}</td>
                <td className="num">{pct(m.cCagr)} / {pct1(m.cMdd)}</td>
                <td className="num">{pct(m.bCagr)}</td>
                <td className="num">{pts(m.seasonDiff)}（{m.seasonT.toFixed(2)}）</td>
                <td>{m.D1 && m.D2 && m.D3 ? '全过' : `未过 ${[m.D1 ? '' : 'D1', m.D2 ? '' : 'D2', m.D3 ? '' : 'D3'].filter(Boolean).join('、')}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        没达标的只有 {missed.map(m => m.zh).join('、')}（回撤本来深到 −98%，浅不了 10 个百分点，但年化反而多 4 个百分点以上）。20 个市场冬半年月均都高于夏半年，可单个市场多半在统计上不显著——普遍性来自「方向几乎全部一致」。
      </p>

      <h4 className="ss-h3">换个算法还成立吗（只报告）</h4>
      <TableWrap label="口径敏感性">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-sensitivity">
          <thead>
            <tr>
              <th scope="col">口径</th>
              <th scope="col" className="num">回撤差</th>
              <th scope="col" className="num">年化差</th>
              <th scope="col" className="num">比 75% 仓位</th>
              <th scope="col" className="num">达标市场</th>
            </tr>
          </thead>
          <tbody>
            {data.sensitivity.map(s => (
              <tr key={s.key}>
                <th scope="row">{s.label}</th>
                <td className="num">{pts(s.dMdd)}</td>
                <td className="num">{pts(s.dCagr)}</td>
                <td className="num">{pts(s.dBavg)}</td>
                <td className="num">{s.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        论文多用不含股息的价格指数，那样策略看起来多赚 {pts(strd.dCagr)} 个百分点，偏乐观；本币、半仓部分不计利息（任务书原写法）时等权年化差 {pts(local.dCagr)}，达标 {local.count} 个市场，结论方向不变。
      </p>

      <h4 className="ss-h3">三次大跌里 C1 各少亏多少</h4>
      <TableWrap label="大跌段">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-crisis">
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
                <th scope="row">{c.peak} 至 {c.trough}</th>
                <td className="num">{pct1(c.H)}</td>
                <td className="num">{pct1(c.C1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：3 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-sell-in-may-intl-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化 / 回撤</th>
              <th scope="col" className="num">比持有：年化 / 回撤</th>
              <th scope="col" className="num">达标市场</th>
              <th scope="col" className="num">2015 年起年化差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(e => (
              <tr key={e.key}>
                <th scope="row">{e.id} {e.label}</th>
                <td className="num">{pct(e.cagr)} / {pct(e.mdd)}</td>
                <td className="num">{pts(e.dCagr)} / {pts(e.dMdd)}</td>
                <td className="num">{e.count} / 20</td>
                <td className="num">{pts(e.dCagr2015)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>仓位规则不改，L-096 的结论也不改</strong>。这项只回答「五月卖出是不是到处都有」：是，而且在论文发表之后、在本站没用过的市场上仍然有。它让 A 股那条「不像是偶然」，但 A 股自己的冬夏差仍不显著，A 股卡片怎么写由管理者决定。</li>
        <li><strong>20 个市场不是 20 份独立证据</strong>：同一次全球大跌（2008、2011、2022）会同时落在这些市场的夏天；安慰剂已经让 20 个市场同步换月份，但有效样本仍然只有约 26 个冬夏。</li>
        <li><strong>最近几年在变弱</strong>：2020 年起等权年化略输持有、只有 {p2020.count} 个市场回撤更浅且年化不差太多。</li>
        <li>美元口径包含汇率涨跌；现金拿的是美国国库券。一些市场（阿根廷、土耳其）外资实际进出有限制，指数收益不等于能拿到的收益。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛与明细见 docs/research/sell-in-may-intl-2026-11-30/（LITERATURE、IDEAS、SPEC、CLARIFY-1、RESULTS、INTEGRATION）。第二实现独立重算 {data.replication.fields} 个关键数字，与主实现完全一致（最大差 {data.replication.maxDiff}）。
        数据：MSCI 国家指数（公开网页月末点位）、美联储圣路易斯分行 FRED（3 个月国库券）。历史统计，不构成投资建议。
      </p>
    </article>
  )
}
