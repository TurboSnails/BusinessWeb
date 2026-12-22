import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cross-market-combo.json'
import RecheckNote from './RecheckNote'

/** L-106 跨市场组合：美股 v2.2 + 港股高股息 + A 股五月卖出（人民币计）。数字来自 docs/research/cross-market-combo-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number | null): string => (v === null ? '—' : `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%`)
const pp = (v: number): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(2)}`
const m = data.main
const [w0, w1] = data.window

interface Stat { cagr: number; mdd: number; sharpe: number }
const MAIN_ROWS: Array<{ key: string; label: string; s: Stat }> = [
  { key: 'C1', label: 'C1 三块各占三分之一（防守型）', s: m.C1 },
  { key: 'C2', label: `C2 按过去 3 年波动倒数分配：波动小的多放（防守型；平均美 ${data.w2.US}% / A ${data.w2.A}% / 港 ${data.w2.HK}%）`, s: m.C2 },
  { key: 'B', label: '对照：三个市场指数各三分之一（每月调回）', s: m.B },
  { key: 'H300', label: '对照：一直持有沪深 300（含股息）', s: m.H300 },
  { key: 'SPX', label: '对照：一直持有标普 500（含股息、换成人民币）', s: m.SPXi },
  { key: 'K', label: `　参照：三个指数只放 ${data.ebar.C1}% 仓位、其余现金（C1 的平均仓位）`, s: m.K_C1 },
  { key: 'US', label: '　组件：美股宏观攻守 v2.2', s: m.US },
  { key: 'A', label: '　组件：A 股五月到十月半仓', s: m.Acomp },
  { key: 'HK', label: '　组件：港股通高股息指数', s: m.HK },
  { key: 'HSI', label: '　指数：恒生指数（含股息、换成人民币）', s: m.HSIi },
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

export default function CrossMarketComboStudy(): JSX.Element {
  const d = data.decomp.mdd
  const compShare = Math.round((d.comp / d.c1VsAvg) * 100)
  const e = data.exec
  return (
    <article className="ss-section lab-study" id="lab-cross-market-combo" aria-labelledby="lab-cross-market-combo-title" data-testid="lab-cross-market-combo">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict}
      </p>
      <h3 id="lab-cross-market-combo-title">A 股、港股、美股各拿一块已检验过的策略合在一起，能不能明显少亏？</h3>
      <RecheckNote id="L-106" />

      <div className="ss-cover lab-answer" data-testid="lab-cross-market-combo-answer">
        <p className="ss-cover__summary">
          <strong>多赚了一点、也少亏了一点，但没有「明显少亏」，两个写法都不通过。</strong>
          以人民币计，{w0} 至 {w1} 三块各占三分之一（C1）年化 {pct(m.C1.cagr)}、最大回撤 {pct(m.C1.mdd)}；
          按波动分配（C2）{pct(m.C2.cagr)} / {pct(m.C2.mdd)}；三个市场指数各三分之一 {pct(m.B.cagr)} / {pct(m.B.mdd)}。
          回撤只浅 {(m.C1.mdd - m.B.mdd).toFixed(1)} 和 {(m.C2.mdd - m.B.mdd).toFixed(1)} 个百分点，门槛要 10 个。
          一直持有标普 500（人民币）{pct(m.SPXi.cagr)} / {pct(m.SPXi.mdd)}，两个组合每年都少赚 3 个多百分点；一直持有沪深 300 只有 {pct(m.H300.cagr)} / {pct(m.H300.mdd)}。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：单一市场里「少亏」几乎都要以「少赚」为代价；但 A 股、港股、美股常常不在同一时间出事，合在一起也许能拿到单一市场拿不到的好处。
        学术研究发现，简单的等分往往不输复杂的优化（DeMiguel 等 2009），但大跌时各国股市容易一起跌（Longin 和 Solnik 2001）。
        <strong>怎么测</strong>：每个市场各拿一块站内检验过的策略——美股用现行宏观攻守 v2.2（降档时放人民币现金），港股用港股通高股息指数（L-098），A 股用五月到十月半仓（L-096），规则一个不改；
        合成只用「各三分之一」或「按过去 3 年波动倒数分配」两种固定算法，不做优化、不借钱。基金费用、调仓成本、汇率都算进去；规则与门槛在算任何组合收益之前写定并单独提交。
      </p>

      <h4 className="ss-h3">主要数字（{w0} 至 {w1}，{data.months} 个月，三块都有真实数据的共同区间）</h4>
      <TableWrap label="候选、对照与组件对比">
        <table className="cs-table" data-testid="lab-cross-market-combo-main">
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

      <GateTable cand="C1" title="C1 三块等分（防守型）" testId="lab-cross-market-combo-gates-c1" />
      <GateTable cand="C2" title="C2 按波动分配（防守型）" testId="lab-cross-market-combo-gates-c2" />
      <p className="ss-p">
        晚一个月执行、成本翻倍两条不过，只是因为回撤还是没浅到 10 个百分点；方向本身不变。如果当初定的是「进攻型」门槛（多赚 ≥ 2 个百分点、回撤不更深），C1 会过——但门槛类型必须事先定，不能看结果再换。
      </p>

      <h4 className="ss-h3">少亏的部分，多少是分散、多少是策略本身</h4>
      <p className="ss-p" data-testid="lab-cross-market-combo-decomp">
        三个指数各自最大回撤的平均是 {pct(d.WA_B)}；C1 少亏 {d.c1VsAvg.toFixed(1)} 个百分点，其中约 {compShare}% 来自三块策略本身比指数少亏（{d.comp.toFixed(1)}），
        约 {100 - compShare}% 来自三块合在一起的分散（{d.divC1.toFixed(1)}）。但只把三个指数合在一起就已经分散掉 {d.divB.toFixed(1)} 个百分点，
        所以对「三个指数各三分之一」只多少亏 {d.c1VsB.toFixed(1)}。多赚的 {data.decomp.ann.c1VsB.toFixed(1)} 个百分点几乎都来自策略本身：
        只把恒指换成港股高股息就多 {pp(data.swap.HK.dAnn)}；只换 A 股半仓年化 {pp(data.swap.A.dAnn)}、回撤浅 {data.swap.A.dMdd.toFixed(1)}；
        只换美股 v2.2 反而年化 {pp(data.swap.US.dAnn)}、回撤深 {Math.abs(data.swap.US.dMdd).toFixed(1)}——这 12 年美股一直涨，降档少赚，组合最深的两次下跌（2015 年 A 股、2021–2022 年港股）美股又没跌。
      </p>

      <h4 className="ss-h3">逐段看（段内累计收益）</h4>
      <TableWrap label="分段累计收益">
        <table className="cs-table" data-testid="lab-cross-market-combo-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">三指数等分</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">标普</th>
              <th scope="col" className="num">美股 v2.2</th>
              <th scope="col" className="num">A 股半仓</th>
              <th scope="col" className="num">港股高股息</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct1(s.C1)}</td>
                <td className="num">{pct1(s.C2)}</td>
                <td className="num">{pct1(s.B)}</td>
                <td className="num">{pct1(s.H300)}</td>
                <td className="num">{pct1(s.SPXi)}</td>
                <td className="num">{pct1(s.US)}</td>
                <td className="num">{pct1(s.Acomp)}</td>
                <td className="num">{pct1(s.HK)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        某一个市场单独出事（2015 年 A 股、2018 年、2022 年）组合明显少亏；2020 年 3 月全球一起急跌，组合和三指数等分跌得一样多。
        2008 年用港股替身补算：组合 {pct1(data.segments[0].C1)}，三指数等分 {pct1(data.segments[0].B)}；2007-07 起整段组合回撤 {pct(data.ext.C1.mdd)}，三指数等分 {pct(data.ext.B.mdd)}。
      </p>

      <h4 className="ss-h3">大跌时三个市场会不会一起跌</h4>
      <TableWrap label="大跌月与其余月份的平均相关">
        <table className="cs-table" data-testid="lab-cross-market-combo-corr">
          <thead>
            <tr>
              <th scope="col">口径</th>
              <th scope="col" className="num">全部月份</th>
              <th scope="col" className="num">大跌月</th>
              <th scope="col" className="num">其余月份</th>
            </tr>
          </thead>
          <tbody>
            {data.corr.map(c => (
              <tr key={c.label}>
                <th scope="row">{c.label}（大跌月 {c.n} 个）</th>
                <td className="num">{c.all.toFixed(2)}</td>
                <td className="num">{c.crash.toFixed(2)}</td>
                <td className="num">{c.rest.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        「大跌月」指三指数等分月跌幅最大的一成月份。2014 年以来大跌多是单一市场出事，三块之间的相关在大跌月并没有升高；
        但算上 2008 年，标普和恒指在大跌月的相关升到 0.58，全球一起跌时分散就不灵了。A 股和港股平时相关最高（约 0.5），是三块里最不分散的一对。
      </p>

      <h4 className="ss-h3">最近还有效吗</h4>
      <TableWrap label="近期分段">
        <table className="cs-table" data-testid="lab-cross-market-combo-recent">
          <thead>
            <tr>
              <th scope="col">起点（至 2026-10）</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">三指数等分</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">标普</th>
            </tr>
          </thead>
          <tbody>
            {data.recent.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}（年化 / 回撤）</th>
                <td className="num">{pct(r.C1.cagr)} / {pct(r.C1.mdd)}</td>
                <td className="num">{pct(r.C2.cagr)} / {pct(r.C2.mdd)}</td>
                <td className="num">{pct(r.B.cagr)} / {pct(r.B.mdd)}</td>
                <td className="num">{pct(r.H300.cagr)} / {pct(r.H300.mdd)}</td>
                <td className="num">{pct(r.SPXi.cagr)} / {pct(r.SPXi.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索（只看看，不能采用）</h4>
      <TableWrap label="探索写法">
        <table className="cs-table" data-testid="lab-cross-market-combo-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col">同口径对照</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(x => (
              <tr key={x.id}>
                <th scope="row">{x.label}</th>
                <td className="num">{pct(x.cagr)}</td>
                <td className="num">{pct(x.mdd)}</td>
                <td>{x.ref}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>三块策略都是在这些数据上检验通过的，组合最高也只能算「历史上没被推翻」；共同区间只有约 12 年、两次 15% 以上的下跌。</li>
        <li>这 12 年标普一枝独秀（其中人民币贬值每年贡献约 0.8 个百分点），任何含 A 股、港股的组合都会跑输它；不能据此推断以后也该全买美股。</li>
        <li>美股部分要靠 QDII 基金：场内溢价平均 {pct(e.premMean)}、最高 {pct(e.premMax)}（2016 年底额度紧张），2025 年以来平均 {pct(e.prem2025Mean)}、最高 {pct(e.prem2025Max)}；场外常限购，降档后可能买不回。计算没扣溢价。</li>
        <li>港股部分走港股通，个人拿 H 股股息要扣 20% 税：扣税后港股组件年化 {pct(e.taxHK)}，C1 {pct(e.taxC1)}，结论不变。</li>
        <li>按月末算回撤，月内（如 2020 年 3 月）的真实回撤更深。第二实现独立重算 {data.replication.n} 个数字完全一致。</li>
      </ul>
    </article>
  )
}
