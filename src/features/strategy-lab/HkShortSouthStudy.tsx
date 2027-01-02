import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/hk-short-south.json'

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

function Trig({ on }: { on: boolean }): JSX.Element {
  return <span className={`lab-tag ${on ? 'lab-tag--fail' : 'lab-tag--pass'}`}>{on ? '触发' : '未触发'}</span>
}

// 回撤差：正 = C1 比同平均仓位浅
const pp = (x: number): string => (x >= 0 ? `浅 ${fmtNum(x, 1)}` : `深 ${fmtNum(-x, 1)}`)

export default function HkShortSouthStudy(): JSX.Element {
  const { main: m, H1, H2, holdout: ho, gates: g, G3, G5, concentration: cc, V1, mechanism: mech, explore: ex } = data
  const v1 = ['4', '6', '13', '26'].map(k => fmtNum((V1.ratios as Record<string, number>)[k], 3)).join(' / ')
  const gateRows: { label: string; need: string; actual: string; ok: boolean }[] = [
    { label: '降波动', need: '年化波动 ÷ 同平均仓位 ≤ 0.97，且夏普不低于同平均仓位', actual: `${fmtNum(m.sigmaRatio, 3)}（无择时信息时约 ${fmtNum(m.jensen, 3)}）；夏普 ${fmtNum(m.C.sharpe, 3)} 对 ${fmtNum(m.Bavg.sharpe, 3)}`, ok: g.G1 },
    { label: '降回撤', need: '最大回撤比同平均仓位浅 ≥ 3 个百分点，且下跌段损失比 ≤ 0.90', actual: `${pp(m.mddDiffPp)}（${fmtPct(m.C.mdd)} 对 ${fmtPct(m.Bavg.mdd)}）；损失比 ${fmtNum(data.Lrel, 3)}`, ok: g.G2 },
    { label: '时机检验', need: `把仓位序列整体平移 ${G3.K} 种，波动比同样低的比例 p ≤ 0.10`, actual: `p ${fmtNum(G3.p, 3)}`, ok: g.G3 },
    { label: '前后两半', need: '2014–2019、2019–2023 各自波动比 < 1 且回撤不更深', actual: `${fmtNum(H1.sigmaRatio, 3)}、${pp(H1.mddDiffPp)}；${fmtNum(H2.sigmaRatio, 3)}、${pp(H2.mddDiffPp)}`, ok: g.G4 },
    { label: '稳健', need: '晚一周执行、改用中位数口径，波动比都 < 1', actual: `晚一周 ${fmtNum(G5.delay, 3)}；中位数口径 ${fmtNum(G5.d4med, 3)}`, ok: g.G5 },
    { label: '不劣于满仓', need: '夏普不低于一直满仓', actual: `${fmtNum(m.C.sharpe, 3)} 对 ${fmtNum(m.B100.sharpe, 3)}`, ok: g.G6 },
  ]
  const vetoRows: { label: string; need: string; actual: string; on: boolean }[] = [
    { label: '依赖单一事件', need: '单段占回撤节省 > 50%，或去掉它后损失比 > 0.95', actual: `${cc.year} 年一段占 ${fmtPct(cc.share, 0)}；去掉后 ${fmtNum(cc.leaveMaxOut, 3)}`, on: cc.triggered },
    { label: '换持续期', need: '4 / 6 / 13 / 26 周里 ≥ 3 个波动比 ≥ 1 或夏普更低', actual: `${v1}（${V1.bad} 个不满足）`, on: V1.triggered },
    { label: '2023-11 以后', need: '波动比 ≥ 1、夏普低 0.05 以上或回撤更深', actual: `${fmtNum(ho.sigmaRatio, 3)}；回撤 ${fmtPct(ho.C.mdd)} 对 ${fmtPct(ho.Bavg.mdd)}`, on: data.holdoutVeto },
  ]
  return (
    <article className="ss-section lab-study" id="lab-hk-short-south" aria-labelledby="lab-hk-short-south-title" data-testid="lab-hk-short-south">
      <p className="lab-status">2026-11-28 · 历史核对已完成 · L-058 · 不通过（预注册等级「{data.verdict}」） · 不建立前推记录 · 不改仓位规则</p>
      <h2 id="lab-hk-short-south-title">港股卖空持仓急升时降仓（盈富基金）：历史核对</h2>
      <div className="ss-cover lab-answer" data-testid="lab-hk-short-south-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          这是在已用过、而且结果大体可预判的历史上做的规则核对，只能证伪，不能确认。降仓规则相对同平均仓位恒定持有，年化波动之比为 {fmtNum(m.sigmaRatio, 3)}（无择时信息时约 {fmtNum(m.jensen, 2)}），最大回撤浅 {fmtNum(m.mddDiffPp, 1)} 个百分点，并依赖 {cc.year} 年这一次下跌；2023-11 以后约 {fmtPct(ho.pReduced, 0)} 的时间在降仓、平均仓位约 {fmtNum(ho.wbar, 2)}，实质是「长期七成仓位加择时」，不是「偶发恐慌时降仓」。
        </p>
        <p className="ss-p">
          不通过：预注册等级「{data.verdict}」——波动比略低于 1，没有被证伪；但降波动、降回撤、稳健、不劣于满仓四道门槛没过，好处几乎全部来自 2021–2022 年一段，2023-11 以后反而波动更大、回撤更深。按 2026-11-28 要求，没有明确通过的一律归「不通过」，不建立前推记录。
        </p>
      </div>
      <p className="ss-p">
        检验的规则：证监会每周公布的淡仓汇总里，按做空市值加权的「4 周淡仓股数变化」高于自身过去 156 周的 90% 分位，就把盈富基金（2800）降到半仓 8 周，其余时间满仓；空仓部分按 1 个月 HIBOR 计息，调仓成本 0.05%。对照是同样平均仓位（{fmtPct(m.wbar, 0)}）每天再平衡的恒定持有。主窗口 {m.window[0]} 至 {m.window[1]}；2023-11 至 2026-11 只用来降级。
      </p>
      <p className="ss-p">
        为什么只能证伪：恒指这段走势在过热读数研究里用过，而且是常识；调研时打印过触发日期，能和公开的下跌对上；口径和「降仓 8 周」是看过部分计数后定的。在这样的历史上，好结果不是证据，只有「不通过」才有分量。
      </p>
      <h3 className="ss-h3">判定：门槛与实际</h3>
      <TableWrap label="港股卖空持仓降仓的判定门槛" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-hk-short-south-gates">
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
              <th scope="row" className="lab-sticky">预注册等级<span className="lab-rule">六道全过且不降级为「未证伪」；波动比 ≥ 1 或夏普低 0.05 以上为「不通过」；其余波动比 &lt; 1 为「不稳定」</span></th>
              <td className="num"><strong>{data.verdict}</strong></td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <h3 className="ss-h3">{data.episodes.length} 次下跌：降仓规则与同平均仓位</h3>
      <TableWrap label="下跌段内的累计收益" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-hk-short-south-episodes">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">峰 → 谷</th>
              <th scope="col" className="num">一直满仓</th>
              <th scope="col" className="num">降仓规则</th>
              <th scope="col" className="num">同平均仓位</th>
              <th scope="col" className="num">少亏<span className="lab-th-sub">百分点</span></th>
            </tr>
          </thead>
          <tbody>
            {data.episodes.map(e => (
              <tr key={e.label}>
                <th scope="row" className="lab-sticky">{e.label}{e.open ? <span className="lab-rule">截至主窗口末仍未结束</span> : null}</th>
                <td className="num">{fmtPct(e.B100)}</td>
                <td className="num">{fmtPct(e.C)}</td>
                <td className="num">{fmtPct(e.Bavg)}</td>
                <td className="num">{fmtNum(e.deltaPp, 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">少亏主要来自 2021–2022 年两段；2015–16、2018 年两段规则反而比同平均仓位多亏。合计损失比 {fmtNum(data.Lrel, 3)}，去掉贡献最大的一段后为 {fmtNum(cc.leaveMaxOut, 3)}。</p>
      <h3 className="ss-h3">必须一起读的限制</h3>
      <ul className="ss-list" data-testid="lab-hk-short-south-limits">
        <li><strong>2023-11 以后失效：</strong>约 {fmtPct(ho.pReduced, 0)} 的时间在降仓，波动比 {fmtNum(ho.sigmaRatio, 3)}，回撤 {fmtPct(ho.C.mdd)} 对 {fmtPct(ho.Bavg.mdd)}。</li>
        <li><strong>对写法敏感：</strong>改用截面中位数口径，波动比 {fmtNum(G5.d4med, 3)}，比同平均仓位还大。</li>
        <li><strong>信号与股价机械相关：</strong>申报门槛是「市值 0.02% 或 3,000 万港元取低」，大盘股股价涨，越过门槛的淡仓就多。主窗口信号与同期 4 周盈富收益相关 {fmtNum(mech.corrMain, 2)}，2023-11 以后 {fmtNum(mech.corrHoldout, 2)}。</li>
        <li><strong>只有一个价格来源：</strong>盈富总收益用东方财富收盘价加除息推算（Yahoo 取不到），与恒指总收益 factsheet 的 1 年、3 年收益差 1.2–1.3 个百分点。</li>
        <li>探索项只报告：南向 20 日净流出时降仓 {fmtNum(ex.E1.sigmaRatio, 3)}；分位改 80% / 95% {fmtNum(ex.E2_q80.sigmaRatio, 3)} / {fmtNum(ex.E2_q95.sigmaRatio, 3)}；20 日波动规则 {fmtNum(ex.E5.sigmaRatio, 3)}；十个月均线 {fmtNum(ex.E6.sigmaRatio, 3)}。两套独立实现的 {data.crosscheck.fields.toLocaleString('en-US')} 项结果完全一致，只说明计算没写错，不说明结论可靠。</li>
      </ul>
      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>不通过：预注册等级「{data.verdict}」，四道门槛没过，依赖单一事件、2023-11 以后否决都触发。按 2026-11-28 要求，没有明确通过的一律归「不通过」，不建立前推记录（资源决定，方向保守）。</li>
        <li>不改仓位规则，不改变综合策略，不输出买卖指令；证监会淡仓数据只作展示。</li>
        <li>{data.cooldownUntil} 前不在同一份淡仓数据上试这条规则的参数变体，也不把「同花顺 · 港股」页的卖空比例分位标签改写成仓位规则。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
      <h3 className="ss-h3">南向个股持股变化（F2）还缺什么</h3>
      <p className="ss-p" data-testid="lab-hk-south-holdings">
        上面的降仓判定只适用于 C1。F2 单独收集港股通每日持股全表，前推从首次实时写入起算。
        月初可买范围要核对沪深两所名单及生效公告。持股榜只展示部分股票，缺失比例不能按零计算。
        满期后另行预注册判定，当前不据此选股或调整仓位。
      </p>
    </article>
  )
}
