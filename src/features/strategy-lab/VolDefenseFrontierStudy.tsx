import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/vol-defense-frontier.json'
import TurbulenceMfForwardRecord from './TurbulenceMfForwardRecord'

/** L-132 波动 / 防守资产族前沿复查：低波股票部分（C1）与金融湍流减半（C2）。
 * 数字来自 docs/research/vol-defense-frontier-2026-12-06/results.json（export_ui.py 导出，第二实现一致）。 */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { C1, C2, B, H } = data.main
const GATE_IDS = ['D1', 'D2', 'D3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gate = (c: 'C1' | 'C2', id: string) => data.gates[c].find(g => g.id === id)!
const r15 = data.recent['2015']
const x4 = data.explore.find(r => r.id === 'X4')!
const c1987 = data.crises.find(c => c.key === '1987')!
const c2020 = data.crises.find(c => c.key === '2020')!
const flagged = data.sensitivity.filter(s => s.flag1987).length

const MAIN_ROWS = [
  { key: 'C2', label: 'C2 湍流减半（板块走势异常时股票砍一半）', s: C2 },
  { key: 'C1', label: 'C1 低波股票部分（股票换成最稳的 10 个行业）', s: C1 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
  { key: 'H', label: '持有标普（大盘含息）', s: H },
]

export default function VolDefenseFrontierStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-vol-defense-frontier" aria-labelledby="lab-vol-defense-frontier-title" data-testid="lab-vol-defense-frontier">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C2 表面「{data.verdict.C2.surface}」、C1「{data.verdict.C1.surface}」· 超预算，只按探索记录 · 不改综合策略
      </p>
      <h3 id="lab-vol-defense-frontier-title">波动与防守资产前沿复查：低波股票、金融湍流</h3>

      <div className="ss-cover lab-answer" data-testid="lab-vol-defense-frontier-answer">
        <p className="ss-cover__summary">
          <strong>找到一个看起来不错的防守写法，但它靠的是一次「刚好」，不能改规则。</strong>
          C2：每月底看 11 个板块的走势相对过去 10 年是否「异常」（金融湍流，Kritzman-Li 2010），异常就把现行的股票砍一半。
          {data.window.start} 至 {data.window.end} 年化 {pct(C2.cagr)}，现行 {pct(B.cagr)}；最大回撤 {pct(C2.mdd)}，现行 {pct(B.mdd)}；夏普 {C2.sharpe.toFixed(2)} 对 {B.sharpe.toFixed(2)}。
          事先定的门槛只差「信号晚一个月」这一条。但回撤变浅有一半来自 1987 年 9 月底那一次亮灯（10 月股灾段 {pct(c1987.C2)} 对现行 {pct(c1987.B)}）；把参数在附近挪动，15 种写法里只有 {flagged} 种在那个月亮灯。
          C1 把股票换成低波行业，回撤几乎没变（{pct(C1.mdd)}），年化少 {(B.cagr - C1.cagr).toFixed(2)} 个百分点，2015 年起只有 {pct(r15.C1.cagr)}，不通过。
          本月美股确认预算已用完，两个结果都只记作探索。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：这一轮先把「研究中」波动页签的 11 项仓位 / 资产类研究逐项对照近年论文与开源项目（见下方「前沿文献与开源项目怎么说」）。
        旧研究里所有防守写法都是把股票换成现金，所以每一个回撤更浅的写法都少约 1 个百分点年化。两条没走过的路：不降仓位而是换成更抗跌的股票（C1，依据「不借钱的人该偏低风险股票」）；
        换一个不同于波动的信号（C2，板块间关系突然异常）。两个都事先选为防守型，门槛、参数在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">主要数字</h4>
      <TableWrap label="候选与现行、持有标普对比">
        <table className="cs-table" data-testid="lab-vol-defense-frontier-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2015 年起年化</th>
              <th scope="col" className="num">2015 年起回撤</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r15[r.key as 'C1' | 'C2' | 'B' | 'H'].cagr)}</td>
                <td className="num">{pct(r15[r.key as 'C1' | 'C2' | 'B' | 'H'].mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">逐条门槛（防守型）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-vol-defense-frontier-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 低波股票部分</th>
              <th scope="col">C2 湍流减半</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => (
              <tr key={id}>
                <th scope="row">{gate('C1', id).label}</th>
                <td>{gate('C1', id).pass ? '过' : '不过'}：{gate('C1', id).text}</td>
                <td>{gate('C2', id).pass ? '过' : '不过'}：{gate('C2', id).text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">四次危机里各亏多少</h4>
      <TableWrap label="危机段累计收益">
        <table className="cs-table" data-testid="lab-vol-defense-frontier-crises">
          <thead>
            <tr>
              <th scope="col">段</th>
              <th scope="col" className="num">现行</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">持有标普</th>
            </tr>
          </thead>
          <tbody>
            {data.crises.map(c => (
              <tr key={c.key}>
                <th scope="row">{c.label}</th>
                <td className="num">{pct(c.B)}</td>
                <td className="num">{pct(c.C1)}</td>
                <td className="num">{pct(c.C2)}</td>
                <td className="num">{pct(c.H)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-vol-defense-frontier-sens">
        读法：2020 年 1 月的亮灯（2–3 月 {pct(c2020.C2)} 对现行 {pct(c2020.B)}）在挪动参数后多数仍成立；1987 年 9 月的亮灯只在 {flagged} / {data.sensitivity.length} 种写法里出现，
        不亮的写法回撤约 −18.5%，过不了「浅 3 个百分点」。比较稳的是另一面：湍流时减半几乎不伤年化（15 种写法夏普都在 {Math.min(...data.sensitivity.map(s => s.sharpe)).toFixed(2)} 以上）。
        湍流月占 {data.turbulence.share}%，其中 {data.turbulence.overlap}% 与「标普跌破均线或现行已偏防守」重合（基础率 {data.turbulence.baseRate}%）。
        最近读数：2026 年 1–8 月连续湍流，{data.turbulence.lastSignal} 已转为不湍流。
      </p>

      <h4 className="ss-h3">前沿文献与开源项目怎么说（逐项）</h4>
      <ul className="ss-list" data-testid="lab-vol-defense-frontier-frontier">
        {data.frontier.map(f => (
          <li key={f.id}><strong>{f.id}</strong>：{f.text}</li>
        ))}
      </ul>

      <h4 className="ss-h3">探索：9 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-vol-defense-frontier-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">窗口</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">对照年化</th>
              <th scope="col" className="num">年化差</th>
              <th scope="col" className="num">回撤差</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.id}>
                <th scope="row">{r.id} {r.label}</th>
                <td>{r.window}</td>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.ref.cagr)}</td>
                <td className="num">{pts(r.cagr - r.ref.cagr)}</td>
                <td className="num">{pts(r.mdd - r.ref.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-vol-defense-frontier-x4">
        最有意思的是 X4：湍流时减下来的仓位不放现金、放管理期货，1987 年起年化 {pct(x4.cagr)}、回撤 {pct(x4.mdd)}（同期现行 {pct(x4.ref.cagr)} / {pct(x4.ref.mdd)}）。
        它继承了 1987 年 9 月那次亮灯，又是看过 C2 结果后才想到的组合，只是线索。
      </p>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>美国 1973–2026 数据已被反复使用，本月美股确认预算又已用完：两个候选只按探索记录，最高也只能是「历史未证伪」。</li>
        <li>湍流用的是整理好的行业数据，真实执行要用板块 ETF（1999 年起）。X4 的前推记录（L-138，见下）改用 9 只 SPDR 板块 ETF：2018-12 至 2026-09 两种湍流信号 94 个月里 81 个月同向；管理期货改用 DBMF / KMLM，与模拟序列月收益相关 0.68。</li>
        <li>低波股票部分 2007 年后明显落后（{pct(data.pubC1.post.C.cagr)} 对现行 {pct(data.pubC1.post.B.cagr)}），与「低波主要是防守行业敞口」的批评一致。</li>
        <li>两套独立实现 {data.replication.n} 个数字一致（最大差 {data.replication.maxDiff.toExponential(1)}）。综合策略与说明书不改。</li>
      </ul>

      <TurbulenceMfForwardRecord />
    </article>
  )
}
