import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/money-credit-cn.json'

/** L-082 A 股货币环境与信用过热择时。数字来自 docs/research/money-credit-cn-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const row = (key: string) => data.main.find(r => r.key === key)!
const H = row('H')
const C1 = row('C1')
const C1avg = row('C1avg')
const E1 = row('E1')
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5'] as const
const gate = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!

export default function MoneyCreditCnStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-money-credit-cn" aria-labelledby="lab-money-credit-cn-title" data-testid="lab-money-credit-cn">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改仓位规则
      </p>
      <h3 id="lab-money-credit-cn-title">A 股货币与信用择时：M2、信贷缺口、M1−M2 剪刀差、两融</h3>

      <div className="ss-cover lab-answer" data-testid="lab-money-credit-cn-answer">
        <p className="ss-cover__summary">
          <strong>没有找到比一直持有沪深 300 更好的写法。</strong>事先选了两个有论文依据的防守写法：货币在收紧（M2 增速近 6 个月下降）就半仓，
          回撤从 {pct(H.mdd)} 浅到 {pct(C1.mdd)}，但年化从 {pct(H.cagr)} 降到 {pct(C1.cagr)}，还不如一直拿 {Math.round((C1.avgPos ?? 0) * 100)}% 仓位（{pct(C1avg.cagr)}），判「{data.gates.C1.verdict}」；
          信用过热（国际清算银行的信贷缺口超过 10）就半仓，2008 年崩盘时它是满仓，回撤与持有一样，判「{data.gates.C2.verdict}」。
          大家常说的 M1−M2 剪刀差看起来最好（年化 {pct(E1.cagr)}、回撤 {pct(E1.mdd)}），但随机挪动时机也能做到差不多（p {data.placebo.E1p.toFixed(2)}），
          好处几乎全来自 2008 年，2023 年以后反而跑输，只能当探索。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么这样测</strong>：先读论文。证据最强的是「信用扩张太快，之后股票收益低、容易崩」（QJE、JF 的跨国研究）和「央行放松时股票收益高」；
        中国人民银行长期把 M2 增速当中介目标，所以用 M2 增速的方向代表松紧。剪刀差、信贷脉冲、社融「领先 A 股」只有券商报告和工作论文，还有研究发现是股市带动 M1，
        按规则只能放探索。数据都晚一个月用（M2 次月中旬才公布），信贷缺口晚六个月。仓位只在 50% 和 100% 之间切换，不借钱。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}，沪深 300 全收益）</h4>
      <TableWrap label="确认候选、对照与两个探索写法">
        <table className="cs-table" data-testid="lab-money-credit-cn-main">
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

      <h4 className="ss-h3">逐条门槛（防守型：回撤要明显浅，年化差不多）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-money-credit-cn-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 货币环境</th>
              <th scope="col">C2 信用过热</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gate('C1', id)
              const b = gate('C2', id)
              return (
                <tr key={id}>
                  <th scope="row">{a.label}</th>
                  <td>{a.pass ? '过' : '不过'}：{a.text}</td>
                  <td>{b.pass ? '过' : '不过'}：{b.text}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：一半时间半仓的规则，回撤会机械地变浅。把 C1 的仓位随机挪到别的月份，回撤的中位数也能浅 {data.placebo.C1median.toFixed(1)} 个百分点，比它实际的还多——所以「回撤浅 10 个百分点」这一条单独看说明不了择时有用，要和年化、安慰剂一起看。
      </p>

      <h4 className="ss-h3">四次大跌里各少亏多少</h4>
      <TableWrap label="危机段收益">
        <table className="cs-table" data-testid="lab-money-credit-cn-episodes">
          <thead>
            <tr>
              <th scope="col">大跌段</th>
              <th scope="col" className="num">持有</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">剪刀差 E1</th>
              <th scope="col" className="num">M1 E4</th>
            </tr>
          </thead>
          <tbody>
            {data.episodes.map(e => (
              <tr key={e.peak}>
                <th scope="row">{e.peak.slice(0, 7)} 至 {e.trough.slice(0, 7)}</th>
                <td className="num">{pct1(e.H)}</td>
                <td className="num">{pct1(e.C1)}</td>
                <td className="num">{pct1(e.C2)}</td>
                <td className="num">{pct1(e.E1)}</td>
                <td className="num">{pct1(e.E4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>信贷缺口只在 2015 年帮上忙；2008 年的崩盘发生在信贷占 GDP 下降的时候，不是信用过热引起的，这类预警本来就对准银行危机。</li>
        <li>剪刀差和 M1 在 2008 年少亏最多，2015 年几乎没用——股灾那半年 M1 随成交暴增在加速，信号反而是满仓。</li>
      </ul>

      <h4 className="ss-h3">探索：13 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-money-credit-cn-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">起点</th>
              <th scope="col" className="num">年化（持有）</th>
              <th scope="col" className="num">最大回撤（持有）</th>
              <th scope="col" className="num">时机 p</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}{r.note ? `（${r.note}）` : ''}</th>
                <td>{r.start}</td>
                <td className="num">{pct(r.cagr)}（{pct(r.hCagr)}）</td>
                <td className="num">{pct(r.mdd)}（{pct(r.hMdd)}）</td>
                <td className="num">{r.p === null ? '—' : r.p.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-money-credit-cn-e1">
        <li>
          <strong>剪刀差（E1）为什么不能采用</strong>：时机安慰剂 p {data.placebo.E1p.toFixed(2)}（单看 M1 的 E4 是 {data.placebo.E4p.toFixed(2)}），都不显著；
          去掉 2008 年那一段，回撤只比持有浅 {data.e1.dropBest.toFixed(1)} 个百分点；2023-11 至 2026-11 年化 {pct(data.e1.reportCagr)}，持有 {pct(data.e1.reportH)}。
          这组 M1、M2 数据之前的股债性价比研究（L-057）已经用过，剪刀差领先 A 股也没有可靠论文支持。
        </li>
        <li>两融：原定写法（净加杠杆速度进入历史前 20%）在 2014–2023 年一次都没触发，因为 2012–2013 年两融标的扩容时余额涨得比 2015 年牛市还快；换成事后定的阈值也主要是在两融刚起步的 2011–2012 年减了仓。</li>
        <li>社融：2015 年以前没有按月、及时可得的社融存量数据，社融脉冲只能从 2017 年测起，年数太短。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>A 股仓位规则不改</strong>。两个确认候选都不通过，探索里的剪刀差只是历史描述。</li>
        <li><strong>这些数据都看过</strong>：沪深 300 全收益被多项研究用过，M1、M2 被 L-057 用过，即使通过也最高只能判「历史未证伪」。</li>
        <li><strong>C1 是翻译</strong>：论文里的「货币松紧」看央行利率的方向，这里用 M2 增速的方向代替，翻译本身可能不准。</li>
        <li><strong>信贷缺口不是当时能看到的版本</strong>：国际清算银行的序列会随统计口径回溯修订。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、逐条门槛和探索明细见 docs/research/money-credit-cn-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replication.fields} 个关键数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：中证指数、中国人民银行（经新浪财经、东方财富）、国际清算银行、上交所、深交所。
      </p>
    </article>
  )
}
