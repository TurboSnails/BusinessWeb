import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/erp-timing-cn.json'

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

function Trig({ on }: { on: boolean }): JSX.Element {
  return <span className={`lab-tag ${on ? 'lab-tag--fail' : 'lab-tag--pass'}`}>{on ? '触发' : '未触发'}</span>
}

// 回撤差：正 = C1 更浅
const pp = (x: number): string => (x >= 0 ? `浅 ${fmtNum(x, 2)}` : `深 ${fmtNum(-x, 2)}`)

export default function ErpTimingCnStudy(): JSX.Element {
  const { main: m, H1, H2, gates: g, downgrades: dg, G5, G6, vetoes: v, E1, explore: ex, prereg } = data
  const v3 = Object.entries(v.V3)
  const gateRows: { label: string; need: string; actual: string; ok: boolean }[] = [
    { label: '降波动', need: '年化波动 ÷ 同平均仓位 ≤ 0.95', actual: `${fmtNum(m.sigmaRatio, 4)}（无择时信息时约 ${fmtNum(m.jensen, 3)}）`, ok: g.G1 },
    { label: '回撤', need: '最大回撤比同平均仓位浅 ≥ 3 个百分点', actual: `${pp(m.mddDiffPp)}（${fmtPct(m.C.mdd)} 对 ${fmtPct(m.Bc.mdd)}）`, ok: g.G2 },
    { label: '夏普不劣', need: '夏普不低于同平均仓位', actual: `${fmtNum(m.C.sharpe, 4)} 对 ${fmtNum(m.Bc.sharpe, 4)}`, ok: g.G3 },
    { label: '前后两半', need: '2010–2016、2017–2023 各自波动比 < 1 且回撤不更深', actual: `${fmtNum(H1.sigmaRatio, 3)}、${pp(H1.mddDiffPp)}；${fmtNum(H2.sigmaRatio, 3)}、${pp(H2.mddDiffPp)}`, ok: g.G4 },
    { label: '时机检验', need: `把仓位序列整体平移 ${G5.K} 种，波动比同样低的比例 p ≤ 0.10`, actual: `p ${fmtNum(G5.p, 3)}`, ok: g.G5 },
    { label: '大跌段', need: '5 次大跌合计亏损 ÷ 同平均仓位 ≤ 0.90', actual: fmtNum(G6.L, 3), ok: g.G6 },
  ]
  const vetoRows: { label: string; need: string; actual: string; on: boolean }[] = [
    { label: '换中证官网 PE', need: `${v.V1window[0]} 至 ${v.V1window[1]}，波动比 > 1 降级`, actual: fmtNum(v.V1, 3), on: dg.V1 },
    { label: '盈利滞后 4 个月', need: '波动比 > 1 降级', actual: fmtNum(v.V2prime, 3), on: dg.V2prime },
    { label: 'z 窗口 36–120 个月', need: '5 个窗口里 ≥ 3 个波动比 > 1 降级', actual: v3.map(([, x]) => fmtNum(x, 3)).join(' / '), on: dg.V3 },
    { label: '依赖单一事件', need: '去掉贡献最大的一段后损失比 > 0.95，或该段占比 > 0.5', actual: `去掉 2015 股灾段后 ${fmtNum(G6.LWithoutTop, 3)}；占比 ${fmtPct(G6.topShare, 1)}`, on: dg.singleEvent },
  ]
  return (
    <article className="ss-section lab-study" id="lab-erp-timing-cn" aria-labelledby="lab-erp-timing-cn-title" data-testid="lab-erp-timing-cn">
      <p className="lab-status">2026-11-28 · 历史核对已完成 · L-057 · 不通过（预注册等级「{data.verdict}」） · 历史核对不是证据 · 不改仓位规则</p>
      <h2 id="lab-erp-timing-cn-title">A 股股债性价比（ERP）三档仓位：历史核对</h2>
      <div className="ss-cover lab-answer" data-testid="lab-erp-timing-cn-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          这是在已公开展示过结果的历史上做的规则核对，只能证伪，不能确认。三档仓位相对同平均仓位恒定持有，年化波动之比为 {fmtNum(m.sigmaRatio, 3)}（无择时信息时约 1.02），最大回撤浅 {fmtNum(m.mddDiffPp, 1)} 个百分点，并依赖 2015 年这一次下跌。按历史频率，前推确认需要约 10 年，在此之前 ERP 只作展示，不改变综合策略和仓位。
        </p>
        <p className="ss-p">
          结论「{data.verdict}」：波动比略低于 1，所以没有被证伪；但六道门槛一道都没过，也不构成任何证据。只用盈利收益率（1 ÷ PE）的写法波动比 {fmtNum(E1.sigmaRatio, 3)}，不比它差——<strong>减国债没有增量</strong>，效果（若有）来自盈利收益率本身，不能称为股债性价比择时。
        </p>
      </div>
      <p className="ss-p">
        检验的规则：月末股债性价比 = 100 ÷ 沪深 300 滚动市盈率（乐咕乐股）− 10 年期国债收益率，取最近 60 个月（含当月）的 z 分数：z ≥ +1 满仓、z ≤ −1 半仓、其余 75%，月末算信号、次日收盘调仓。资产是沪深 300 全收益，扣 ETF 年费 0.20%，空仓部分按 1.5% 计息，换档成本 0.1%。对照是同样平均仓位（{fmtPct(m.wbar, 0)}）每天再平衡的恒定持有。主窗口 {m.window[0]} 至 {m.window[1]}。
      </p>
      <p className="ss-p">
        为什么只能证伪：站内「股债息差」页早已展示同一信号触轨后的涨跌，60 个月窗口和 ±1 阈值是看过降仓月份之后选的。在这样的历史上，好结果不是证据，只有「不通过」才有分量。
      </p>
      <h3 className="ss-h3">判定：门槛与实际</h3>
      <TableWrap label="ERP 三档仓位的判定门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-erp-timing-cn-gates">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">条件<span className="lab-th-sub">门槛</span></th>
              <th scope="col" className="num">实际</th>
            </tr>
          </thead>
          <tbody>
            {gateRows.map(x => (
              <tr key={x.label}>
                <th scope="row" className="lab-sticky">{x.label}<span className="lab-rule">{x.need}</span></th>
                <td className="num"><Mark ok={x.ok} /><span className="lab-th-sub">{x.actual}</span></td>
              </tr>
            ))}
            {vetoRows.map(x => (
              <tr key={x.label}>
                <th scope="row" className="lab-sticky">降级：{x.label}<span className="lab-rule">{x.need}</span></th>
                <td className="num"><Trig on={x.on} /><span className="lab-th-sub">{x.actual}</span></td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">结论<span className="lab-rule">六道全过且不降级为「未证伪」；波动比 ≥ 1 为「不通过」；其余波动比 &lt; 1 为「不稳定」</span></th>
              <td className="num"><strong>{data.verdict}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <h3 className="ss-h3">5 次大跌：三档仓位与同平均仓位</h3>
      <TableWrap label="大跌段内的累计收益" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-erp-timing-cn-episodes">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">峰 → 谷</th>
              <th scope="col" className="num">三档仓位</th>
              <th scope="col" className="num">同平均仓位</th>
              <th scope="col" className="num">少亏<span className="lab-th-sub">百分点</span></th>
            </tr>
          </thead>
          <tbody>
            {G6.episodes.map(e => (
              <tr key={e.label}>
                <th scope="row" className="lab-sticky">{e.label}</th>
                <td className="num">{fmtPct(e.C)}</td>
                <td className="num">{fmtPct(e.Bc)}</td>
                <td className="num">{fmtNum(e.deltaPp, 2)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="lab-sticky">{G6.truncated.label}<span className="lab-rule">截至主窗口末仍未结束，不计入损失比</span></th>
              <td className="num">{fmtPct(G6.truncated.C)}</td>
              <td className="num">{fmtPct(G6.truncated.Bc)}</td>
              <td className="num">—</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">2010–2014 年两段，规则多数时间满仓，反而亏得更多；少亏主要来自 2015 年股灾那一段（占 {fmtPct(G6.topShare, 0)}）。去掉它，合计损失比从 {fmtNum(G6.L, 3)} 变成 {fmtNum(G6.LWithoutTop, 3)}。</p>
      <h3 className="ss-h3">必须一起读的限制</h3>
      <ul className="ss-list" data-testid="lab-erp-timing-cn-limits">
        <li><strong>降波动只来自前半段：</strong>2010–2016 年波动比 {fmtNum(H1.sigmaRatio, 3)}，2017–2023 年 {fmtNum(H2.sigmaRatio, 3)}；换中证官网市盈率（{fmtNum(v.V1, 3)}）、换中证全指（{fmtNum(ex.E5.sigmaRatio, 3)}）、2023-11 以后（{fmtNum(data.holdout.sigmaRatio, 3)}）都是规则波动更大。</li>
        <li><strong>前半段数据不可核对：</strong>2010–2015 年的信号完全依赖 2005–2010 年的乐咕市盈率，而它在 2011 年以前无法与中证官方核对。</li>
        <li><strong>时机不比随机好：</strong>把仓位序列随机错开，约五分之一能做到同样低的波动比（p {fmtNum(G5.p, 2)}）。</li>
        <li><strong>站内页面写法只是探索：</strong>「股债息差」页的 750 日 ±2σ 写法（触下轨降到半仓）波动比 {fmtNum(ex.E4.sigmaRatio, 3)}、回撤{pp(ex.E4.mddDiffPp)} 个百分点，看起来更好；但它是早已展示过结果的写法，只报告、不能据此采用，预注册的禁令也不允许把站内展示规则改写成仓位规则另作检验。</li>
        <li>加 M1−M2 剪刀差的写法更差（{fmtNum(ex.E2prime.sigmaRatio, 3)}）；信号晚一个月 {fmtNum(ex.E6.sigmaRatio, 3)}；扩张窗口分位在主窗口一次都没触发。两套独立实现的 {data.crosscheck.fields} 个结果完全一致，只说明计算没写错，不说明结论可靠。</li>
      </ul>
      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>不改仓位规则，不改变综合策略，不输出买卖指令；在前推通过之前 ERP 只作展示。</li>
        <li>不通过：六道判定条件全部未过；按用户 2026-11-28 要求「靠谱的、有用的才保留」，未明确过门槛的归「不通过」。预注册等级照实为「{data.verdict}」。</li>
        <li>已建的前推记录在后台自动继续，不影响仓位：{prereg.forwardStart} 起每月末记一次档位、只追加；贵档新进入满 3 次且满 60 个月后判定，最迟 {prereg.forwardDeadline}；前推期波动比 ≤ {fmtNum(prereg.forwardC, 2)} 且回撤不更深才算通过。即使贵档月份的波动真的高 50%，前推通过率也只有约 {prereg.forwardPower.x15}（高 30% 时约 {prereg.forwardPower.x13}）。</li>
        <li>前推期内不改规则、阈值和窗口。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
    </article>
  )
}
