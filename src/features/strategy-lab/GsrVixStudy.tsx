import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/gsr-vix.json'

const pct = (v: number | null | undefined, d = 1): string => (v == null ? '—' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`)
const num = (v: number | null | undefined): string => (v == null ? '—' : String(Math.round(v)))

/** L-060 金银比 + 波动双高：美股加仓与白银替代。数字来自 docs/research/gsr-vix-bottom-2026-11-29/ui.json（独立第二实现逐项一致） */
export default function GsrVixStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-gsr-vix" aria-labelledby="lab-gsr-vix-title" data-testid="lab-gsr-vix">
      <p className="lab-status">{data.date} · 不通过 · 独立第二实现逐项一致 · 你提出的想法</p>
      <h2 id="lab-gsr-vix-title">金银比 + 波动双高时美股加仓，反转初期换白银</h2>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">{data.summary}。</p>
      </div>

      <p className="ss-p">
        你的观察：美股跌到最低点时金银比和 VIX 往往都很高，之后美股反转，反转初期白银涨得比标普快。我们把它写成规则：金银比和标普 20 日波动同时处在各自过去 10 年的 90% 分位以上，就在之后 6 个月（隔 2 个月执行，和宏观攻守同口径）
        把美股加到 1.3 倍（C1），或者多出来的 0.3 换成白银（C2）；基准是「按收益目标 × 1.3」配置（M13）。这个想法是看过历史图形后提出的，站内也早就展示过金银比叠加标普的图，所以历史数据只能用来证伪，不能证明它有效。
      </p>
      <ul className="ss-list">
        <li><strong>{data.statusText}</strong></li>
        {data.keyFacts.map(f => <li key={f.label}><strong>{f.label}</strong>：{f.value}</li>)}
      </ul>

      <TableWrap label="金银比 + 波动双高的两种做法与对照">
        <table className="cs-table" data-testid="lab-gsr-vix-table">
          <thead>
            <tr>
              <th scope="col">做法（1973-03 至 2026-10）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">月度回撤</th>
              <th scope="col" className="num">日度回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">1973–1999</th>
              <th scope="col" className="num">2000–2026</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map(r => (
              <tr key={r.name}>
                <th scope="row">{r.name}{r.note ? <span className="lab-rule">{r.note}</span> : null}</th>
                <td className="num">{pct(r.cagr, 2)}</td>
                <td className="num">{pct(r.mddMonthly)}</td>
                <td className="num">{pct(r.mddDaily)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.cagr1973_1999, 2)}</td>
                <td className="num">{pct(r.cagr2000_2026, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">历次下跌底部：金银比、波动真的都很高吗？</h3>
      <p className="ss-p">
        1970 年以来标普每一次跌 15% 以上的底部：金银比与波动在各自 10 年历史里的分位、是否触发联合信号，以及事后底部之后 3 / 6 个月白银与标普的涨幅。金银比是同步甚至滞后的读数，「底部时很高」多半是事后才看得清。
      </p>
      <TableWrap label="历次下跌底部的金银比、波动与白银表现">
        <table className="cs-table" data-testid="lab-gsr-vix-events">
          <thead>
            <tr>
              <th scope="col">底部</th>
              <th scope="col" className="num">跌幅</th>
              <th scope="col" className="num">金银比分位</th>
              <th scope="col" className="num">波动分位</th>
              <th scope="col">信号</th>
              <th scope="col" className="num">3 个月 标普 / 白银</th>
              <th scope="col" className="num">6 个月 标普 / 白银</th>
            </tr>
          </thead>
          <tbody>
            {data.events.map(e => (
              <tr key={e.trough}>
                <th scope="row">{e.trough}</th>
                <td className="num">{pct(e.depth)}</td>
                <td className="num">{num(e.gsrPct)}</td>
                <td className="num">{num(e.volPct)}</td>
                <td>{e.gsrPct == null ? '—' : e.signal ? '触发' : '未触发'}</td>
                <td className="num">{pct(e.spx3m)} / {pct(e.silver3m)}</td>
                <td className="num">{pct(e.spx6m)} / {pct(e.silver6m)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">为什么不通过、为什么 C2 也不能用</h3>
      <ul className="ss-list">
        <li>C1：2008 年 10 月信号出现后标普又跌了约 30% 才在 2009 年 3 月见底，1.3 倍全额吃到，月度回撤比 M13 深 6.9 个百分点，超过事先写定的 2 个百分点。</li>
        <li>C2：事先写定的门槛全过，等级「历史未证伪（强）」；但按预注册，历史数据只能证伪，页面一律归「不通过」，不能采用。</li>
        {data.caveats.map(c => <li key={c}>{c}</li>)}
      </ul>
      <p className="ss-p lab-rule">登记簿 L-060 · 数据：世界银行商品价格（金、银月均价）、Yahoo Finance、FRED（VIX）、本站标普日线。</p>
    </article>
  )
}
