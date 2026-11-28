import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/lowvol-core-cn.json'

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

// MDD、年化在数据里已是百分数
const pc = (x: number): string => `${fmtNum(x, 2)}%`
const shallower = (s: number, b: number): string => (s >= b ? `浅 ${fmtNum(s - b, 2)}` : `深 ${fmtNum(b - s, 2)}`)

type Cand = typeof data.C1

export default function LowvolCoreCnStudy(): JSX.Element {
  const { C1, C2, disposition: dp } = data
  const row = (c: Cand, need: [string, string, string, string, string, string, string]) => [
    { label: '同仓位降波动', need: need[0], actual: `${fmtNum(c.volRatio, 3)}（两半 ${fmtNum(c.halves[0], 3)} / ${fmtNum(c.halves[1], 3)}）`, ok: c.gates.G1 },
    { label: '同仓位少跌', need: need[1], actual: `回撤${shallower(c.mdd.S, c.mdd.B)} 点，L ${fmtNum(c.L, 3)}`, ok: c.gates.G2 },
    { label: '比少买宽基少跌', need: need[2], actual: `βr ${fmtNum(c.br, 3)}，Lβ ${fmtNum(c.Lbeta, 3)}`, ok: c.gates.G3 },
    { label: '同波动回撤不更深', need: need[3], actual: `${pc(c.mdd.S)} 对 ${pc(c.mdd.Bstar)}`, ok: c.gates.G4 },
    { label: '安慰剂', need: need[4], actual: `Holm p ${fmtNum(c.holmP, 3)}`, ok: c.gates.G5 },
    { label: '夏普不劣', need: need[5], actual: `${fmtNum(c.sharpe.S, 3)} 对 ${fmtNum(c.sharpe.B, 3)}`, ok: c.gates.G6 },
    { label: '收益代价有限', need: need[6], actual: `${pc(c.ann.S)} 对 ${pc(c.ann.B)}`, ok: c.gates.G7 },
  ]
  const r1 = row(C1, ['≤ 0.85，两半 ≤ 0.90', '回撤浅 ≥ 5 点且 L ≤ 0.80', 'βr ≤ 0.91 且 Lβ ≤ 0.90', '比同波动对照深不超过 1 点', '残差平移 p（Holm）≤ 0.10', '≥ 沪深 300 − 0.02', '年化 ≥ 沪深 300 − 1.5 点'])
  const r2 = row(C2, ['≤ 0.95，两半 ≤ 0.97，且 C1 ≤ 0.98', '浅 ≥ 2 点且 L ≤ 0.93', 'βr ≤ 0.98 且 Lβ ≤ 0.97', '同', '同', '同', '≥ 沪深 300 − 0.5 点'])
  return (
    <article className="ss-section lab-study" id="lab-lowvol-core-cn" aria-labelledby="lab-lowvol-core-cn-title" data-testid="lab-lowvol-core-cn">
      <p className="lab-status">{dp.date} · 已完成 · L-053 · 不通过（预注册等级「{C1.level === C2.level ? C1.level : `${C1.level} / ${C2.level}`}」） · 不建立前推记录 · 不改仓位</p>
      <h2 id="lab-lowvol-core-cn-title">A 股防守核心：红利低波替代或 30% 倾斜沪深 300</h2>
      <div className="ss-cover lab-answer" data-testid="lab-lowvol-core-cn-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          这是在已公开展示过、而且方向众所周知（2021–2024 年红利低波大幅跑赢）的历史上做的规则核对，只能证伪，不能确认。{data.window[0].slice(0, 7)} 至 {data.window[1].slice(0, 7)}，红利低波全收益与沪深 300 全收益同为满仓时，年化波动之比为 {fmtNum(C1.volRatio, 3)}，最大回撤浅 {fmtNum(C1.mdd.S - C1.mdd.B, 1)} 个百分点。与「少买一点沪深 300、风险暴露相同」的对照相比，大跌段损失比 Lβ 为 {fmtNum(C1.Lbeta, 3)}，大跌段 β 比 βr 为 {fmtNum(C1.br, 3)}；四段大跌里 Lβ 主要取决于 2021 年那一段。
        </p>
        <p className="ss-p">
          处理：<strong>未达同仓位降波动、同仓位少跌两道门槛；按用户 2026-11-28 要求归「不通过」，不建立前推记录</strong>（这是资源决定，方向保守：只会减少采用的可能）；2023-11 以后的数据不再读取。预注册等级照实为「{C1.level}」。A 股核心持仓不变。
        </p>
      </div>
      <p className="ss-p">
        检验的写法：C1 股票部分 100% 换成中证红利低波全收益（H20269）；C2 70% 沪深 300 全收益 + 30% 红利低波，月末再平衡。两边都扣 ETF 年费 0.20% 和 5% 红利税，空仓部分按 1.5% 计息。对照有三个：同仓位（100% 沪深 300）、同 β 暴露（β × 沪深 300 + 现金，也就是「少买一点宽基」）、同波动。主窗口 {data.window[0]} 至 {data.window[1]}，共 {data.days.toLocaleString('en-US')} 个交易日，全部在红利低波发布之后。
      </p>
      <h3 className="ss-h3">判定：门槛与实际</h3>
      <TableWrap label="红利低波替代与倾斜的判定门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-lowvol-core-cn-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">条件<span className="lab-th-sub">门槛：C1；C2</span></th>
              <th scope="col" className="num">C1 整体替换</th>
              <th scope="col" className="num">C2 30% 倾斜</th>
            </tr>
          </thead>
          <tbody>
            {r1.map((x, i) => (
              <tr key={x.label}>
                <th scope="row" className="lab-sticky">{x.label}<span className="lab-rule">{x.need}；{r2[i].need}</span></th>
                <td className="num"><Mark ok={x.ok} /><span className="lab-th-sub">{x.actual}</span></td>
                <td className="num"><Mark ok={r2[i].ok} /><span className="lab-th-sub">{r2[i].actual}</span></td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">依赖单一事件<span className="lab-rule">2021–2023 段；去掉后 Lβ &gt; 1 或占比 &gt; 0.5 即降级</span></th>
              <td className="num"><span className="lab-tag lab-tag--fail">触发</span><span className="lab-th-sub">占少亏 {fmtPct(C1.deltaShare, 0)}，去掉后 Lβ {fmtNum(C1.without2021.Lbeta, 2)}</span></td>
              <td className="num"><span className="lab-tag lab-tag--fail">触发</span><span className="lab-th-sub">占少亏 {fmtPct(C2.deltaShare, 0)}，去掉后 Lβ {fmtNum(C2.without2021.Lbeta, 2)}</span></td>
            </tr>
            <tr>
              <th scope="row" className="lab-sticky">结论<span className="lab-rule">预注册等级；处理按用户要求归「不通过」</span></th>
              <td className="num"><strong>{C1.level}</strong> → <strong>{dp.status}</strong></td>
              <td className="num"><strong>{C2.level}</strong> → <strong>{dp.status}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <h3 className="ss-h3">四段大跌：红利低波、沪深 300 与「少买宽基」</h3>
      <TableWrap label="大跌段内的累计收益" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-lowvol-core-cn-segments">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">峰 → 段末</th>
              <th scope="col" className="num">红利低波</th>
              <th scope="col" className="num">沪深 300</th>
              <th scope="col" className="num">少买宽基<span className="lab-th-sub">同 β</span></th>
              <th scope="col" className="num">C2</th>
            </tr>
          </thead>
          <tbody>
            {C1.segments.map((s, i) => (
              <tr key={s.label}>
                <th scope="row" className="lab-sticky">{s.label}{i === C1.segments.length - 1 ? <span className="lab-rule">截至主窗口末，尚未见底</span> : null}</th>
                <td className="num">{fmtPct(s.S)}</td>
                <td className="num">{fmtPct(s.B)}</td>
                <td className="num">{fmtPct(s.Bbeta)}</td>
                <td className="num">{fmtPct(C2.segments[i].S)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <h3 className="ss-h3">必须一起读的限制</h3>
      <ul className="ss-list" data-testid="lab-lowvol-core-cn-limits">
        <li><strong>少跌几乎全部来自 2021–2023 一段：</strong>那一段红利低波涨、沪深 300 跌；去掉它，红利低波比「少买宽基」还多跌（Lβ {fmtNum(C1.without2021.Lbeta, 2)}）。2015 年股灾里它比同 β 对照多跌。</li>
        <li><strong>降波动不够：</strong>同仓位波动只低 {fmtPct(1 - C1.volRatio, 1)}（门槛 15%）。30% 倾斜的 {fmtNum(C2.volRatio, 3)} 只比「纯分散」基线 {fmtNum(data.baseline, 3)} 低一点。</li>
        <li><strong>只能证伪：</strong>中证红利的一直持有结果早已公开，红利低波在站内长期展示，2021–2024 年跑赢是常识，这段历史又处在利率下行的顺风里。在这样的历史上，好结果不是证据。</li>
        <li><strong>一部分来自多配银行：</strong>相对沪深 300 的月度超额对「沪深 300 银行 − 沪深 300」回归，斜率 {fmtNum(data.bank.slope, 2)}（t {fmtNum(data.bank.t, 1)}）；指数的 β 在这十年里漂移明显（估计 {fmtNum(data.drift, 3)}），编制规则 2020 年也改过版。</li>
        <li>发布前回填的 2006–2013 年波动比 {fmtNum(data.E1.C1, 3)}，没有降波动。两套独立实现的 {data.crosscheck.fields} 个结果完全一致，只说明计算没写错，不说明结论可靠。</li>
      </ul>
      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>不通过：未达门槛，按用户 2026-11-28 要求不再建立前推记录；A 股核心持仓不变，不输出买卖指令。</li>
        <li>{dp.cooldownUntil} 前不在同一批中证指数数据上试这道题的变体（换指数、换倾斜比例、换窗口、加择时）。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
    </article>
  )
}
