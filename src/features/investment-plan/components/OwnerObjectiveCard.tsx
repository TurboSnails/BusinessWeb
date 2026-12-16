// 作者持仓按新目标（2026-12-06）的评估：结论一行常显（含 2008 级别最深），两种算法的对照、危机回放与「股票 + 加密合计 → 2008 级别回撤」读数表折叠。
// 数字来自按新目标复算（研究登记簿 L-142）的数据文件，是 2026-12-04 收盘价下的快照；只报告，不给买卖建议。
import React from 'react'
import { OBJECTIVE, OBJ_STATUS_LABEL, type ObjectiveData } from '../../strategy-lab/data/objective-rescore'
import { TableWrap } from '../../../components/ui'

type Owner = ObjectiveData['owner']
type Verdict = Owner['real']

const signed1 = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`
const dd1 = (n: number): string => `−${Math.abs(n).toFixed(1)}%`
const pct1 = (n: number): string => `${n.toFixed(1)}%`
const share0 = (n: number): string => `${Math.round(n * 100)}%`

const CRISIS_NAME: Record<string, string> = {
  gfc2008: '2008 金融危机',
  dotcom: '2000–02 科网泡沫',
  covid2020: '2020 疫情急跌',
  hike2022: '2022 加息熊市',
}

function VerdictRow({ name, note, v }: { name: string; note: string; v: Verdict }): JSX.Element {
  return (
    <tr>
      <th scope="row">
        {name}
        <small>{note}</small>
      </th>
      <td className="ip-muted">{v.window[0]} 至 {v.window[1]}</td>
      <td>{pct1(v.portfolio.cagr)} / {dd1(v.portfolio.mdd)}</td>
      <td>{pct1(v.spy.cagr)} / {dd1(v.spy.mdd)}</td>
      <td>{signed1(v.dR)}</td>
      <td>{signed1(v.dD)}</td>
      <td data-testid="ip-objective-status">{OBJ_STATUS_LABEL[v.status]}</td>
    </tr>
  )
}

export function OwnerObjectiveCard({ owner = OBJECTIVE.owner }: { owner?: Owner }): JSX.Element {
  const both = owner.real.status !== 'pass' && owner.pureBeta.status !== 'pass'
  const gfc = owner.crises.find(c => c.id === 'gfc2008')
  return (
    <section className="ip-owner-objective" aria-labelledby="ip-owner-objective-title" data-testid="ip-owner-objective">
      <h2 id="ip-owner-objective-title" className="ip-h2">
        旧组合回顾（12 月 4 日）
      </h2>
      <p className="ip-muted">
        以下为旧组合评估，未包含本次模拟调仓。新目标（2026-12-06）：比一直持有标普 500（SPY），年化多出的要大于回撤加深的，年化最多少 1 个百分点。按 {owner.pricesAsOf} 收盘的持仓快照计算，之后调过仓，数字待重算。
      </p>
      <p className={both ? 'ip-stress-line is-breached' : 'ip-stress-line'} data-testid="ip-objective-verdict">
        {both
          ? `两种算法都不过线：回撤加深的比年化多出的还多。真实价格回测年化多 ${signed1(owner.real.dR)}、回撤深 ${signed1(owner.real.dD)} 个百分点；去掉选股成分只看 β，年化多 ${signed1(owner.pureBeta.dR)}、回撤深 ${signed1(owner.pureBeta.dD)}。`
          : `真实价格回测：${OBJ_STATUS_LABEL[owner.real.status]}；只看 β：${OBJ_STATUS_LABEL[owner.pureBeta.status]}。`}
        {gfc ? ` 2008 级别危机估计最深 ${dd1(gfc.mdd)}（SPY ${dd1(gfc.spy)}），每只同时跌到自己历史最深是 ${dd1(owner.simultaneousWorst)}。` : ''}
      </p>
      <details className="ip-note" data-testid="ip-objective-more">
        <summary>展开：两种算法对比、危机回放、仓位与回撤读数</summary>
        <TableWrap label="目标验证对比" className="ip-table-wrap">
          <table className="ip-table" data-testid="ip-objective-table">
            <thead>
              <tr>
                <th scope="col">算法</th>
                <th scope="col">窗口</th>
                <th scope="col">组合 年化 / 最大回撤</th>
                <th scope="col">SPY</th>
                <th scope="col">Δ年化（百分点）</th>
                <th scope="col">Δ回撤（百分点，加深为正）</th>
                <th scope="col">按新目标</th>
              </tr>
            </thead>
            <tbody>
              <VerdictRow name="真实价格回测" note="现在这些股票过去五年的真实走势；是知道它们涨过之后挑的，偏乐观" v={owner.real} />
              <VerdictRow name="只看 β（没有选股能力）" note="每只换成相近指数 × 自己的 β，能回放到 2001 年、含 2008" v={owner.pureBeta} />
            </tbody>
          </table>
        </TableWrap>
        <p className="ip-muted">同一窗口 QQQ：真实价格段 {pct1(owner.real.qqq.cagr)} / {dd1(owner.real.qqq.mdd)}。</p>

        <h3 className="ip-h3">放回过去的危机（期初买入、不再平衡）</h3>
        <TableWrap label="危机回放结果" className="ip-table-wrap">
          <table className="ip-table" data-testid="ip-objective-crises">
            <thead>
              <tr>
                <th scope="col">情景</th>
                <th scope="col">窗口</th>
                <th scope="col">组合最深</th>
                <th scope="col">SPY</th>
                <th scope="col">QQQ</th>
              </tr>
            </thead>
            <tbody>
              {owner.crises.map(c => (
                <tr key={c.id}>
                  <th scope="row">{CRISIS_NAME[c.id] ?? c.label}</th>
                  <td className="ip-muted">{c.start} ~ {c.end}</td>
                  <td>{dd1(c.mdd)}</td>
                  <td>{dd1(c.spy)}</td>
                  <td>{dd1(c.qqq)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">每只同时跌到自己历史最深</th>
                <td className="ip-muted">假想上限</td>
                <td>{dd1(owner.simultaneousWorst)}</td>
                <td>—</td>
                <td>—</td>
              </tr>
            </tbody>
          </table>
        </TableWrap>
        <p className="ip-muted">
          当时还没上市的（Cerebras、比特币、Rocket Lab、Palantir、SoFi 等）用相近指数 × 自己的 β 代替，比特币用纳指 100 代替只是权宜，实际可能更深。
        </p>

        <h3 className="ip-h3">股票 + 加密合计占多少，对应 2008 级别跌多少（读数表）</h3>
        <p className="ip-muted">
          现在股票 + 加密约占 {share0(owner.riskyShare)}，其余是现金。把上面的危机回放按比例缩放（现金不涨不跌、各持仓同比例），只是读数，不是建议；买什么、配多少由作者自己决定。
        </p>
        <TableWrap label="仓位与回撤读数" className="ip-table-wrap">
          <table className="ip-table" data-testid="ip-objective-sizing">
            <thead>
              <tr>
                <th scope="col">股票 + 加密合计</th>
                <th scope="col">2008 级别估计最深</th>
                <th scope="col">2000–02 级别估计最深</th>
              </tr>
            </thead>
            <tbody>
              {owner.sizing.map(r => (
                <tr key={r.share}>
                  <th scope="row">{share0(r.share)}</th>
                  <td>{dd1(r.dd2008)}</td>
                  <td>{dd1(r.dd2000)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {gfc ? <p className="ip-muted">对照：2008 年一直持有 SPY 最深 {dd1(gfc.spy)}。历史回放不是预测，也不是最坏情形。</p> : null}
      </details>
    </section>
  )
}
