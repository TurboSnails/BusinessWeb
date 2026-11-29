import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from './LabTable'
import data from './data/dead-cat-bounce-us.json'
import cn from './data/dead-cat-bounce.json'

type Row = (typeof data.layers.validate)['C1']

const NAMES = [
  { id: 'C1', name: 'C1 宽池', rule: '剔除成交额最小 30% 后的美股；10 日内跌 ≥ 25%、随后 20 日内从低点反弹 ≥ 10% 的股票，之后 60 日不持有' },
  { id: 'C2', name: 'C2 大盘池', rule: '同一规则，只看成交额前 500 的股票（退市少，幸存者偏差较轻）' },
] as const
const LAYERS = [
  { id: 'explore', name: '探索' },
  { id: 'validate', name: '验证' },
] as const
const VARIANT_NAMES: Record<string, string> = {
  bounce_05: '反弹门槛 5%',
  bounce_15: '反弹门槛 15%',
  cooldown_60: '冷却 60 日',
  cooldown_180: '冷却 180 日',
  avoid_window_20: '回避 20 日',
  avoid_window_120: '回避 120 日',
}

function Mark({ ok }: { ok: boolean }): JSX.Element {
  return <span className={`lab-tag ${ok ? 'lab-tag--pass' : 'lab-tag--fail'}`}>{ok ? '过' : '不过'}</span>
}

export default function DeadCatBounceUsStudy(): JSX.Element {
  const h = data.headline
  const v = data.layers.validate
  const e = data.layers.explore
  const cnV = cn.layers.validate.C1
  const variants = data.variants.filter(x => x.layer === 'validate')
  return (
    <article className="ss-section lab-study" id="lab-dead-cat-bounce-us" aria-labelledby="lab-dead-cat-bounce-us-title" data-testid="lab-dead-cat-bounce-us">
      <p className="lab-status">2026-11-30 · 已完成 · L-070 · C1、C2 都不支持 · 不改仓位规则</p>
      <h2 id="lab-dead-cat-bounce-us-title">美股暴跌后反弹（死猫跳）回避：在美股有没有效</h2>
      <div className="ss-cover lab-answer" data-testid="lab-dead-cat-bounce-us-answer">
        <p className="ss-cover__kicker">一句话</p>
        <p className="ss-cover__summary">
          美股上无效。同等仓位下，2010 年至 2023-10 美股宽池剔除「暴跌后刚反弹」的股票，年化波动从 {fmtPct(h.volFull, 2)} 降到 {fmtPct(h.volAvoid, 2)}，最大回撤从 {fmtPct(h.mddFull)} 变为 {fmtPct(h.mddAvoid)}，夏普 {fmtNum(h.sharpeFull)} → {fmtNum(h.sharpeAvoid)}；但这些股票之后 60 日相对同档对照的超额只有 {fmtPct(v.C1.mean, 2, true)}（t {fmtNum(v.C1.t, 2)}，不显著），按事件平均反而多赚 {fmtPct(v.C1.eventMean, 1, true)}，回避扣成本后每笔少赚 {fmtPct(-v.C1.avoidNet, 1)}。两个写法在探索段、验证段都不支持。
        </p>
        <p className="ss-p">
          数据只含现在仍上市的美股（{data.nCodes.toLocaleString('en-US')} 只普通股），没有一只退市股：继续跌到退市的死猫跳恰好缺失，结果偏向「反弹」，所以既不能据此否定死猫跳，也不能据此采用。等权股票池口径，不等于对 ETF 或综合策略持仓的结论。1996–2009 年作探索，2010 年至 2023-10 作验证；2023-11 以后的数据没有读。
        </p>
      </div>
      <h3 className="ss-h3">判定：门槛与实际</h3>
      <p className="lab-legend">门槛与 A 股版相同：60 日超额 ≤ −1.5% 且 t ≤ −2；逐年稳定 = 去掉事件最多的一年后仍 ≤ −0.75%，且事件 ≥ 50 的年份里至少 60% 为负；降波动 = 同等仓位下波动比 ≤ 0.98 或回撤浅 ≥ 1 个百分点、夏普不低 0.02 以上，且优于随机剔除；扣成本后回避净收益 ≥ +1.0%。</p>
      <TableWrap label="两种回避写法在探索段和验证段的检验结果" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dead-cat-bounce-us-table">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">写法</th>
              <th scope="col" className="num">事件数</th>
              <th scope="col" className="num">之后 60 日超额<span className="lab-th-sub">t 值</span></th>
              <th scope="col">超额显著</th>
              <th scope="col">逐年稳定</th>
              <th scope="col">降波动<span className="lab-th-sub">波动比</span></th>
              <th scope="col">扣成本<span className="lab-th-sub">回避净收益</span></th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            {NAMES.flatMap(({ id, name, rule }) => LAYERS.map(({ id: layer, name: layerName }) => {
              const r: Row = data.layers[layer][id]
              return (
                <tr key={`${id}-${layer}`}>
                  <th scope="row" className="lab-sticky">
                    {name} · {layerName}
                    {layer === 'explore' ? <span className="lab-rule">{rule}</span> : null}
                  </th>
                  <td className="num">{r.events.toLocaleString('en-US')}</td>
                  <td className="num">{fmtPct(r.mean, 2, true)}<span className="lab-th-sub">t {fmtNum(r.t, 2)}</span></td>
                  <td><Mark ok={r.s1} /></td>
                  <td><Mark ok={r.s2} /></td>
                  <td><Mark ok={r.s3} /><span className="lab-th-sub">{fmtNum(r.volRatio)}</span></td>
                  <td><Mark ok={r.s5} /><span className="lab-th-sub">{fmtPct(r.avoidNet, 2, true)}</span></td>
                  <td><strong>{r.grade}</strong></td>
                </tr>
              )
            }))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        四格「超额显著」都不过：最接近的是探索段大盘池（{fmtPct(e.C2.mean, 2, true)}，t {fmtNum(e.C2.t, 2)}），均值够了但不显著。降波动四格都过，扣成本四格都不过。
      </p>
      <h3 className="ss-h3">和 A 股比</h3>
      <ul className="ss-list" data-testid="lab-dead-cat-bounce-us-cn">
        <li>A 股（L-051）验证段反弹股之后 60 日超额 {fmtPct(cnV.mean, 2, true)}（t {fmtNum(cnV.t, 2)}），死猫跳是显著的；美股只有 {fmtPct(v.C1.mean, 2, true)}（t {fmtNum(v.C1.t, 2)}），弱且不显著。</li>
        <li>A 股剔除后最大回撤反而加深（{fmtPct(cn.headline.mddFull)} → {fmtPct(cn.headline.mddAvoid)}）；美股等权池波动比 {fmtNum(v.C1.volRatio)}、回撤略浅。但 A 股是市值加权，美股是等权，口径不同；美股改成市值加权（2010 年起）波动比只有 {fmtNum(data.mcap2010.volRatio)}，回撤 {fmtPct(data.mcap2010.mddFull)} → {fmtPct(data.mcap2010.mddAvoid)}，几乎没有差别。</li>
        <li>两地共同点：按事件逐个平均反弹股之后都是跑赢的（危机年事件扎堆、之后多是涨），回避扣成本都不赚，都不晋级。</li>
      </ul>
      <h3 className="ss-h3">必须一起读的限制</h3>
      <ul className="ss-list" data-testid="lab-dead-cat-bounce-us-limits">
        <li>没有退市股。粗算：验证段宽池只要约 {fmtPct(data.survivorship.toS1, 1)} 的事件在 60 日内以 −100% 退市，跑输幅度就会到门槛附近（显著性要重算）；美股暴跌股的实际退市率很可能在这个量级。大盘池退市少，跑输也略多（{fmtPct(v.C2.mean, 2, true)}），方向一致但同样不显著。</li>
        <li>降波动主要来自剔除窗口内年化波动约 77% 的股票（对照约 34%）：它们风险确实高，但平均收益不低，所以剔除只换来波动略降、收益变少。</li>
        <li>反弹后 60 日内收盘跌破反弹前低点的比例：事件股 {fmtPct(data.breach.event, 1)}，同档对照 {fmtPct(data.breach.main_control, 1)}——死猫跳「再探新低」并不比普通股票更常见。</li>
        <li>前后共记录 {data.trials} 条试验；变体只作报告，不能用来挽救结论。主实现与独立第二实现事件逐条一致、判定数字一致。</li>
      </ul>
      <h3 className="ss-h3">探索变体（验证段宽池，只报告）</h3>
      <TableWrap label="验证段宽池各变体的超额" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-dead-cat-bounce-us-variants">
          <thead><tr><th scope="col" className="lab-sticky">变体</th><th scope="col" className="num">事件数</th><th scope="col" className="num">回避期超额<span className="lab-th-sub">t 值</span></th></tr></thead>
          <tbody>
            {variants.map(x => (
              <tr key={x.name}>
                <th scope="row" className="lab-sticky">{VARIANT_NAMES[x.name] ?? x.name}</th>
                <td className="num">{(x.events ?? 0).toLocaleString('en-US')}</td>
                <td className="num">{fmtPct(x.mean, 2, true)}<span className="lab-th-sub">t {fmtNum(x.t, 2)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">只有把回避期缩短到 20 日时跑输显著（t ≤ −2），其余写法都接近 0。这是事后挑出来的一行，不能据此采用。</p>
      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>两个写法都不晋级，不改仓位规则，也不用于 ETF 或综合策略；90 天内不在美股同类规则上换参数重试。以后若取得含退市股的美股数据，可按同一预注册原样重跑一次。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
    </article>
  )
}
