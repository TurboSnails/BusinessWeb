import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/hk-timing.json'

/** L-083 港股指数趋势择时（防守型）。数字来自 docs/research/hk-timing-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const gap = (a: number, b: number): string => Math.abs(a - b).toFixed(2)
const { C1, C2, B1, H } = data.main
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const rep = data.report
const x12b = data.explore.find(r => r.key === 'X12b_sell_in_may_half')!

interface MainStat { cagr: number; mdd: number; sharpe: number; exposure: number; ddPeak?: string; ddTrough?: string; firstHalf?: number; secondHalf?: number }

const MAIN_ROWS: Array<{ key: string; label: string; s: MainStat }> = [
  { key: 'C1', label: 'C1 10 个月均线（月末高于均线持有，否则全部现金）', s: C1 },
  { key: 'C2', label: 'C2 12 个月动量（过去 12 个月含息收益超过现金就持有）', s: C2 },
  { key: 'B1', label: `对照：一直只拿 ${B1.exposure.toFixed(0)}% 恒指、其余现金`, s: B1 },
  { key: 'H', label: '持有恒生指数（含息）', s: H },
]

export default function HkTimingStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-hk-timing" aria-labelledby="lab-hk-timing-title" data-testid="lab-hk-timing">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改任何仓位规则
      </p>
      <h3 id="lab-hk-timing-title">港股趋势择时：恒指跌破均线就换现金，能不能少跌又不少赚？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-hk-timing-answer">
        <p className="ss-cover__summary">
          <strong>不能。回撤确实浅了很多，但少赚太多，还不如一直只拿六成仓位。</strong>
          {data.window.start} 至 {data.window.end}，10 个月均线年化 {pct(C1.cagr)}、12 个月动量 {pct(C2.cagr)}，一直持有恒指 {pct(H.cagr)}；
          最大回撤 {pct(C1.mdd)} / {pct(C2.mdd)}，持有 {pct(H.mdd)}，浅了约 {gap(C1.mdd, H.mdd)} 个百分点。
          按事先写定的「防守型」门槛，回撤要浅 10 个百分点（做到了），年化最多只能少 1 个百分点（少了 {gap(C1.cagr, H.cagr)} / {gap(C2.cagr, H.cagr)}，没做到）；
          而一直只拿 {B1.exposure.toFixed(0)}% 恒指年化 {pct(B1.cagr)}、回撤 {pct(B1.mdd)}，两项都不比均线差。两个写法都「不通过」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：研究地图里港股的「趋势」「仓位」两行都没做过。趋势跟踪是证据最多的择时方法之一（一个世纪、几十个市场），但主要论文的样本里没有恒生指数，站内 14 国检验也没有香港；
        港股的熊市又深又长（1997–98、2000–03、2008、2018–2024），看起来正是趋势规则擅长的环境。文献同时提醒：单个指数上趋势主要是降波动、降回撤，很难多赚，所以两个候选事先都按「防守型」判。
        <strong>怎么测</strong>：月末收盘看信号、当天调仓，现金放港元 1 个月拆息；每次进出扣 0.15%；恒指没有免费的长期含息指数，股息 2000 年起用盈富基金实际分红、之前按 3.2% 估算。预注册在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与持有恒指对比">
        <table className="cs-table" data-testid="lab-hk-timing-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">1988–2007 年化</th>
              <th scope="col" className="num">2007–2026 年化</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}{r.s.ddPeak && r.s.ddTrough ? `（${r.s.ddPeak.slice(0, 4)}–${r.s.ddTrough.slice(0, 4)}）` : ''}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.exposure.toFixed(0)}%</td>
                <td className="num">{r.s.firstHalf === undefined ? '—' : pct(r.s.firstHalf)}</td>
                <td className="num">{r.s.secondHalf === undefined ? '—' : pct(r.s.secondHalf)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：均线和动量的最大回撤都出现在 2018–2024 年的长熊里——港股反复反弹又跌破，规则来回进出，累计亏损接近四成。1988–2007 年港股大涨，规则平均只有六成时间在场，年化少了约 2.7 个百分点，这是不通过的主因。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-hk-timing-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 10 个月均线</th>
              <th scope="col">C2 12 个月动量</th>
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
      <p className="ss-p">
        防守那一边很稳：两半、晚一个月、去掉 2008 年、成本翻倍，回撤都浅 15–22 个百分点。但「少跌」大部分来自平均只拿六成仓位：把同样的进出节奏随机挪到别的月份，危机里也能少跌四成左右，
        真正来自时点的部分在统计上分辨不出来。
      </p>

      <h4 className="ss-h3">七段大跌（持有回撤 ≥ 20%）</h4>
      <TableWrap label="七段大跌里的跌幅">
        <table className="cs-table" data-testid="lab-hk-timing-segments">
          <thead>
            <tr>
              <th scope="col">前高 → 谷底（月末）</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">C1 均线</th>
              <th scope="col" className="num">C2 动量</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.peak}>
                <th scope="row">{s.peak} → {s.trough}</th>
                <td className="num">{pct(s.H)}</td>
                <td className="num">{pct(s.C1)}</td>
                <td className="num">{pct(s.C2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>均线七段都少跌；动量在 1989 年这种「趋势还在向上时突然急跌」里全吃。1997 年 10 月的股灾两者都在场，跌完才出。</li>
        <li data-testid="lab-hk-timing-daily">看每天收盘，持有最深跌 {pct(rep.dailyMdd.H)}，两个规则都是 {pct(rep.dailyMdd.C1)}（1997 年 8–10 月，两个多月跌四成多，月末信号来不及）。</li>
      </ul>

      <h4 className="ss-h3">补充核对（不参与判定）</h4>
      <ul className="ss-list" data-testid="lab-hk-timing-report">
        <li>
          <strong>2000 年以后用盈富基金（2800）实际含息收益</strong>：均线年化 {pct(rep.tradable.C1.cagr)}、回撤 {pct(rep.tradable.C1.mdd)}，持有盈富 {pct(rep.tradable.H.cagr)} / {pct(rep.tradable.H.mdd)}。
          这一段几乎达标，但它是事后挑出的时段，不能据此改判；全期不过主要是 1988–2007 年牛市里踏空。
        </li>
        <li>包含 1987 年股灾（1987-10 起，只有均线能算）：均线 {pct(rep.from1987.C1.cagr)} / {pct(rep.from1987.C1.mdd)}，持有 {pct(rep.from1987.H.cagr)} / {pct(rep.from1987.H.mdd)}，结论不变。</li>
        <li>1999 年前股息率改成 2.2% 或 4.2%，年化差变化不到 0.3 个百分点；「恒指价格 + 盈富分红」与恒指总收益指数 2019–2026 年化 {pct(rep.gtr.approx)} 对 {pct(rep.gtr.gtr)}。</li>
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-hk-timing-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">时段</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">平均仓位</th>
              <th scope="col" className="num">同期持有</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.window}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.exposure.toFixed(0)}%</td>
                <td className="num">{pct(r.hCagr)} / {pct(r.hMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>趋势参数很敏感</strong>：动量 3 个月最差、9 个月最好，均线 8 个月回撤最浅、12 个月最深，没有一段参数普遍好；挑最好的一格就是数据挖掘。</li>
        <li data-testid="lab-hk-timing-x12b">
          <strong>最有意思的一格</strong>：「五月卖出」（每年 5–10 月只拿一半）年化 {pct(x12b.cagr)}、回撤 {pct(x12b.mdd)}，接近持有的收益、回撤浅约 15 个百分点。
          但经典论文（Bouman &amp; Jacobsen 2002）里香港恰好是少数例外，这里又是 {data.explore.length} 格里挑出来的，只能当以后前推的候选。
        </li>
        <li>AH 溢价、港元拆息急升、总结余腰斩、美联储加息这几条港股特有的读数，都没有稳定地降低回撤；它们没有可靠文献支撑，本来就只放探索。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则，不建前推记录</strong>。趋势在港股降回撤是真的，但效果和「少拿点股票」差不多；想少跌，直接降低港股仓位更简单。</li>
        <li><strong>数据都看过</strong>：恒指走势、200 日乖离（L-035）、盈富 250 日涨跌（L-075）都已被计算，本研究最高只能判「历史未证伪」；这次连主门槛都没过。</li>
        <li><strong>口径</strong>：月末收盘，看不到月内回撤；1999 年前股息是估算；1996 年 7 月前的港元现金用美国国库券代替（联系汇率下接近但不相同）；主窗口从 1988 年开始，不含 1987 年股灾（数据所限，含上后更差）。</li>
        <li>港股趋势规则的参数变体 2027-02-28 前不在同一数据上再做确认检验。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/hk-timing-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff}）。
        数据：Yahoo Finance（恒生指数、恒生国企）；东方财富（盈富基金、AH 溢价指数、恒指总收益）；香港金融管理局；FRED；港交所《Fact Book 1999》。
      </p>
    </article>
  )
}
