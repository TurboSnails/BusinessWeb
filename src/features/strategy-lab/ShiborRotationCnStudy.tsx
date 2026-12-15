import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/shibor-rotation-cn.json'

/** L-145 Shibor 3M「看方向」成长 / 红利轮动。数字来自 docs/research/shibor-rotation-cn-2026-12-14/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pct1 = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`
const signed = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(2)}%`
const row = (key: string) => data.main.find(r => r.key === key)!
const GATE_IDS = ['G1', 'G2', 'G3', 'R1', 'R2', 'R4', 'R5', 'R6'] as const
const gate = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const C1 = row('C1')
const C2 = row('C2')
const B1 = row('B1')
const B2 = row('B2')
const H = row('H')
const v2 = data.video.rows[1]
const vB2 = data.video.rows[3]

export default function ShiborRotationCnStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-shibor-rotation-cn" aria-labelledby="lab-shibor-rotation-cn-title" data-testid="lab-shibor-rotation-cn">
      <p className="lab-status">
        {data.date} · {data.id} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 超预算 · 用户要求 · 不改仓位规则
      </p>
      <h3 id="lab-shibor-rotation-cn-title">Shibor「看方向」成长 / 红利轮动：视频里十年四倍，拉长看还灵吗？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-shibor-rotation-cn-answer">
        <p className="ss-cover__summary">
          <strong>视频的数字基本能复现，但不能当成可靠规则。</strong>规则：每月最后一个交易日，3 个月期 Shibor 不高于近三个月末的平均，下月全仓创业板；否则全仓红利。
          视频说的 2016-11 至 2026-11，100 万轮动到 {data.video.claim.rotation} 万；这里红利腿用红利低波算出 {v2.main} 万（按视频的当天换、万分之五算 {v2.videoCost} 万），两腿各半只有 {vB2.main} 万。
          可是从创业板指有数据的 {data.window.start.slice(0, 7)} 算起，C1 年化 {pct(C1.cagr)}、回撤 {pct(C1.mdd)}，C2 {pct(C2.cagr)} / {pct(C2.mdd)}；
          两腿各半 {pct(B1.cagr)} / {pct(B2.cagr)}，持有沪深 300 {pct(H.cagr)} / {pct(H.mdd)}。
          好处几乎都在 2018 年以后，前半段轮动反而输给各半；把换仓月份随机挪开，也有 {Math.round(data.gates.C1.p * 100)}% / {Math.round(data.gates.C2.p * 100)}% 的机会赚得一样多，
          回撤还比沪深 300 深 7–9 个百分点。两个候选都判「{data.gates.C2.verdict}」。
        </p>
      </div>

      <p className="ss-p" data-testid="lab-shibor-rotation-cn-current">
        <strong>现在的读数</strong>：{data.current.m} Shibor 3M {data.current.s.toFixed(4)}%，近三个月末平均 {data.current.mean3.toFixed(4)}%，按这条规则 12 月应拿<strong>{data.current.leg}</strong>。
        12 月 1 日换仓后到 {data.since.to}，C1 {signed(data.since.C1)}，两腿各半 {signed(data.since.B1)}，沪深 300 {signed(data.since.H)}。只是信息，不是操作建议。
      </p>

      <p className="ss-p">
        <strong>怎么测的</strong>：先写好规则与门槛再算（预注册 {data.prereg}）。视频没说「成长」「红利」是哪个指数，取最常见的创业板指全收益；红利腿两个版本：中证红利（C1）、红利低波（C2）。
        信号在月末出、下一个交易日收盘换仓（Shibor 上午 11 点公布，当天换也做得到，放在探索里），每次换仓双边 0.2%，每条腿每年扣 0.5% 基金费。
        门槛按你定的目标：对持有沪深 300「年化多出的百分点大于回撤多出的百分点」，并且轮动要胜过「两腿各半不动」，否则好处只是来自拿了创业板和红利。
      </p>

      <h4 className="ss-h3">主要数字（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选、对照与单腿">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">类型</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">1 元变成</th>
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
                <td className="num">{r.final.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">平均每年换仓 {data.switchesPerYear} 次，{data.growthShare}% 的月份拿创业板。信号反过来用（该拿创业板时拿红利），C1 年化只有 {pct(data.inverse.C1.cagr)}、回撤 {pct(data.inverse.C1.mdd)}——信号里有一点信息，只是不够稳。</p>

      <h4 className="ss-h3">逐条门槛</h4>
      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 创业板 ↔ 中证红利</th>
              <th scope="col">C2 创业板 ↔ 红利低波</th>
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
      <p className="ss-p">G3 的 Holm 校正把同一季度另外两个 A 股确认候选（L-135）一起算，共 4 个；不校正时 C2 的 p 也只是勉强小于 0.10。</p>

      <h4 className="ss-h3">对一对视频：2016-11-30 投 100 万，到 2026-11-30（万元）</h4>
      <TableWrap label="视频窗口复现">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-video">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">本研究口径</th>
              <th scope="col" className="num">视频口径（当天换、万五、不扣费）</th>
            </tr>
          </thead>
          <tbody>
            {data.video.rows.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.main.toFixed(1)}</td>
                <td className="num">{r.videoCost === null ? '—' : r.videoCost.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>视频说：轮动 {data.video.claim.rotation} 万、一直拿红利 {data.video.claim.dividend} 万、各半 {data.video.claim.half} 万、2026 年轮动 +{data.video.claim.y2026}%。这里 2026 年（到 11-30）C1 {signed(data.video.y2026.C1)}、C2 {signed(data.video.y2026.C2)}，沪深 300 {signed(data.video.y2026.H)}。</li>
        <li>视频挑的十年刚好是这条规则最好的一段：起点前的 2010–2016 年它跑输各半，2025 年一年 C1 就赚了 {pct(data.yearly.find(y => y.year === '2025')!.C1)}（创业板大涨那年信号多数月份在成长）。</li>
      </ul>

      <h4 className="ss-h3">逐年收益</h4>
      <TableWrap label="逐年收益">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-yearly">
          <thead>
            <tr>
              <th scope="col">年份</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">B1 各半</th>
              <th scope="col" className="num">创业板</th>
              <th scope="col" className="num">中证红利</th>
              <th scope="col" className="num">沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {data.yearly.map(y => (
              <tr key={y.year}>
                <th scope="row">{y.year}{y.year === '2010' ? '（7 月起）' : y.year === '2026' ? '（到 11 月）' : ''}</th>
                <td className="num">{pct1(y.C1)}</td>
                <td className="num">{pct1(y.C2)}</td>
                <td className="num">{pct1(y.B1)}</td>
                <td className="num">{pct1(y.G)}</td>
                <td className="num">{pct1(y.D1)}</td>
                <td className="num">{pct1(y.H)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">三次大跌里的最大回撤</h4>
      <TableWrap label="危机段回撤">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-crisis">
          <thead>
            <tr>
              <th scope="col">大跌段</th>
              <th scope="col" className="num">C1</th>
              <th scope="col" className="num">C2</th>
              <th scope="col" className="num">B1 各半</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">成长腿</th>
              <th scope="col" className="num">红利低波</th>
            </tr>
          </thead>
          <tbody>
            {data.crisis.map(c => (
              <tr key={c.label}>
                <th scope="row">{c.label}</th>
                <td className="num">{pct1(c.C1)}</td>
                <td className="num">{pct1(c.C2)}</td>
                <td className="num">{pct1(c.B1)}</td>
                <td className="num">{pct1(c.H)}</td>
                <td className="num">{pct1(c.G)}</td>
                <td className="num">{pct1(c.D2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">2008 年级别的崩盘里它和持有沪深 300 一样跌七成多：Shibor 的方向管的是「拿哪种股票」，不管「拿不拿股票」，大熊市里两条腿一起跌。</p>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">同窗口各半年化</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.label}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.ref)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>回看长度很敏感：和近 2 个月比还行，和近 6 / 12 个月比就跑输各半，说明「三个月」这个参数本身可能是挑出来的。</li>
        <li>加一个 5 个基点的「不够明显就不换」反而大幅变差，信号的好处来自很小的利率波动，容易是噪声。</li>
      </ul>

      <h4 className="ss-h3">最近 12 个月的信号</h4>
      <TableWrap label="最近信号">
        <table className="cs-table" data-testid="lab-shibor-rotation-cn-signals">
          <thead>
            <tr>
              <th scope="col">月末</th>
              <th scope="col" className="num">Shibor 3M</th>
              <th scope="col" className="num">近三个月末平均</th>
              <th scope="col">下月拿</th>
            </tr>
          </thead>
          <tbody>
            {data.signals.map(s => (
              <tr key={s.m}>
                <th scope="row">{s.m}</th>
                <td className="num">{s.s.toFixed(4)}%</td>
                <td className="num">{s.mean3.toFixed(4)}%</td>
                <td>{s.leg}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改「我的策略」，不建前推记录</strong>。两个候选都没过时机安慰剂和前后两半；视频的十年正好落在它最好的一段。</li>
        <li><strong>这些数据都被看过</strong>，视频作者也已公布过结果，即使全过也最高只能判「历史未证伪」。本月 A 股确认名额已用满，按你的要求照算，标「超预算 · 用户要求」。</li>
        <li>指数代替 ETF：创业板 ETF、红利 ETF 有跟踪误差；红利低波 ETF 2019 年才上市。</li>
      </ul>
      <p className="ss-p">
        预注册、数据核对、逐条门槛和探索明细见 docs/research/shibor-rotation-cn-2026-12-14/（SPEC、DATA-CHECK、RESULTS）。第二实现（Node）独立重算 {data.replication.fields} 个关键数字，与主实现一致（最大差 {data.replication.maxDiff.toExponential(1)}）。
        数据：东方财富（Shibor 3M）、中证指数、国证指数。
      </p>
    </article>
  )
}
