import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/tier-buffer.json'

/** L-115 宏观攻守档位缓冲带。数字来自 docs/research/tier-buffer-2026-12-01/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`
const { B, C1, H, K1 } = data.main

const MAIN_ROWS = [
  { key: 'C1', label: `C1 综合分缓冲带（δ = ${data.delta.toFixed(2)}）· 防守型`, s: C1 },
  { key: 'B', label: '现行综合策略（宏观攻守 v2.2，不借钱）', s: B },
]

export default function TierBufferStudy(): JSX.Element {
  const recent = data.windows.find(w => w.key === 'r2015')!
  return (
    <article className="ss-section lab-study" id="lab-tier-buffer" aria-labelledby="lab-tier-buffer-title" data-testid="lab-tier-buffer">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · {data.verdict} · 不改综合策略
      </p>
      <h3 id="lab-tier-buffer-title">档位缓冲带：让仓位档位少来回翻，值不值得</h3>

      <div className="ss-cover lab-answer" data-testid="lab-tier-buffer-answer">
        <p className="ss-cover__summary">
          <strong>不值得，综合策略不改。</strong>给综合分加一道缓冲（要多越过分界线 {data.delta.toFixed(2)} 才换档），1973–2026 年每年调档从 {B.switchesPerYear} 次降到 {C1.switchesPerYear} 次，
          「换了下个月又换回来」从 {B.aba} 次降到 {C1.aba} 次；可是最大回撤从 {pct(B.mdd)} 变成 {pct(C1.mdd)}，年化 {pct(C1.cagr)} 对 {pct(B.cagr)}。
          原因是 1987 年 9 月综合分刚好跌破分界，现行降到七成迎接 10 月股灾，加了缓冲的仍持八成五。少交易省下的成本每年只有约 {(B.costBpPerYear - C1.costBpPerYear).toFixed(0)} 个基点。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么研究</strong>：页面上的每日档位 2025 年翻了 {data.daily.n1['2025']} 次、2026 年 {data.daily.n1['2026']} 次（6 月 4 日转中性、5 日又转回）。
        实际仓位只在每月最后一个交易日定档，所以先查月度档位：1973 年以来每年换档约 4 次，其中约四分之一下个月就换回去。文献（Davis &amp; Norman 1990、Novy-Marx &amp; Velikov 2016 等）认为缓冲带是最可靠的省成本办法，但它同时会推迟真正该动的那一次。
      </p>

      <TableWrap label="缓冲带与现行对比">
        <table className="cs-table" data-testid="lab-tier-buffer-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window[0]} 至 {data.window[1]}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">每年调档</th>
              <th scope="col" className="num">年换手</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.trough.slice(0, 4)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.switchesPerYear.toFixed(2)} 次</td>
                <td className="num">{r.s.turnoverPerYear.toFixed(1)}%</td>
              </tr>
            ))}
            <tr>
              <th scope="row">持有标普（参考）</th>
              <td className="num">{pct(H.cagr)}</td>
              <td className="num">{pct(H.mdd)}（{H.trough.slice(0, 4)}）</td>
              <td className="num">{H.sharpe.toFixed(2)}</td>
              <td className="num">—</td>
              <td className="num">—</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">逐条门槛（防守型：回撤明显更浅、年化差不多）</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-tier-buffer-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">结果</th>
            </tr>
          </thead>
          <tbody>
            {data.gates.map(g => (
              <tr key={g.id}>
                <th scope="row">{g.id} {g.label}</th>
                <td>{g.pass ? '过' : '不过'}：{g.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>晚动一步，好坏看运气</strong>：1987 年那一段现行 {pct(data.seg1987.B)}、缓冲带 {pct(data.seg1987.C1)}；2020 年 1–3 月反过来，现行 {pct(data.seg2020.B)}、缓冲带 {pct(data.seg2020.C1)}。
          把同样多、同样长的「不动」随机放到历次换档上，缓冲带的表现排在中间（p = {data.placeboP.toFixed(3)}），说明它挑的时点没有信息。
        </li>
        <li data-testid="lab-tier-buffer-recent">
          <strong>2015 年以来</strong>缓冲带略好：年化 {pct(recent.C1.cagr)} 对 {pct(recent.B.cagr)}，回撤 {pct(recent.C1.mdd)} 对 {pct(recent.B.mdd)}，但这正是 2020 年那一次的效果，不能单独当理由。
        </li>
        <li>同平均仓位的等比缩放（{pct(K1.cagr)} / {pct(K1.mdd)}）也比缓冲带好。</li>
      </ul>

      <h4 className="ss-h3">探索（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-tier-buffer-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">每年调档</th>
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
                <td className="num">{r.switchesPerYear.toFixed(2)}</td>
                <td className="num">{pts(r.dCagr)}</td>
                <td className="num">{pts(r.dMdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">凡是让降档变慢的写法，回撤都被 1987 年拉深；只让升档变慢，年化少半个百分点；缓冲宽度从 0.05 到 0.20 结论都一样。</p>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>综合策略不改，说明书不改</strong>。每日档位来回翻是展示问题：建议页面标明「月中为预估，月末最后一个交易日定档」，月中与上月末正式档不同时显示「待月末确认」。按日度档位交易已在另一项研究判过更差。</li>
        <li>日度档位要「连续 2 天不变才认」，2025 年也只从 {data.daily.n1['2025']} 次降到 {data.daily.n2['2025']} 次。</li>
        <li><strong>口径</strong>：月末收益、每单位换手扣 0.05%；1973–2026 年数据已被反复使用，即便通过最高也只能判「历史未证伪」。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/tier-buffer-2026-12-01/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现独立重算 {data.replication.n} 个数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：Kenneth R. French Data Library；FRED（v2.2 分项读数）。
      </p>
    </article>
  )
}
