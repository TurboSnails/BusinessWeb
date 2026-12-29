// 作者持仓按 2026-12-06 目标的评估：先给现组合的结论（过没过线、差多少、最坏大概亏多少），算法对照与危机回放折叠；
// 旧组合（2026-12-04）的结果单独折叠保留。数字都来自复算数据文件；只报告，不给买卖建议。
import { Details } from '../../../components/ui/Details'
import React from 'react'
import { OBJECTIVE, OBJ_STATUS_LABEL, type ObjectiveData } from '../../strategy-lab/data/objective-rescore'
import { OWNER_CAPITAL_USD, OWNER_LINES } from '../ownerPortfolio'
import { OWNER_RESCORE, rescoreMatches, type OwnerRescore } from '../ownerRescore'
import { TableWrap } from '../../../components/ui'
import { Target } from 'lucide-react'
import { OwnerFold } from './OwnerFold'

type Owner = ObjectiveData['owner']
type Verdict = Owner['real']

const signed1 = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`
const dd1 = (n: number): string => `−${Math.abs(n).toFixed(1)}%`
const pct1 = (n: number): string => `${n.toFixed(1)}%`
const share0 = (n: number): string => `${Math.round(n * 100)}%`

/** 按本金折算的亏损，取整到百美元 */
const usdLoss = (pct: number): string => `$${(Math.round((OWNER_CAPITAL_USD * Math.abs(pct)) / 10000) * 100).toLocaleString('en-US')}`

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

/** 两种算法对照、危机回放、仓位读数三张表；现组合与旧组合共用 */
function ObjectiveDetail({ id, owner, common, risky, proxyNote }: {
  id: string
  owner: Owner
  common?: OwnerRescore['common']
  /** 非现金部分怎么称呼：现组合没有加密资产 */
  risky: string
  proxyNote: string
}): JSX.Element {
  const gfc = owner.crises.find(c => c.id === 'gfc2008')
  return (
    <>
      <TableWrap label="目标验证对比" className="ip-table-wrap">
        <table className="ip-table ip-objective-wide" data-testid={`${id}-table`}>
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
            <VerdictRow name="真实价格回测" note="这些股票过去五年的真实走势，Cerebras 上市前用芯片指数代替；是知道它们涨过之后挑的，偏乐观" v={owner.real} />
            <VerdictRow name="只看 β（没有选股能力）" note="每只换成相近指数 × 自己的 β，能回放到 2001 年、含 2008" v={owner.pureBeta} />
            {common && (
              <tr>
                <th scope="row">
                  全部用真实价格
                  <small>从 Cerebras 上市那天算起，只有 {common.days} 个交易日</small>
                </th>
                <td className="ip-muted">{common.start} 至 {common.end}</td>
                <td>累计 {signed1(common.portfolio.total)}% / {dd1(common.portfolio.mdd)}</td>
                <td>累计 {signed1(common.spy.total)}% / {dd1(common.spy.mdd)}</td>
                <td>—</td>
                <td>—</td>
                <td>不足以判断</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableWrap>
      <p className="ip-muted">同一窗口 QQQ：真实价格段 {pct1(owner.real.qqq.cagr)} / {dd1(owner.real.qqq.mdd)}。</p>

      <h3 className="ip-h3">放回过去的危机（期初买入、不再平衡）</h3>
      <TableWrap label="危机回放结果" className="ip-table-wrap">
        <table className="ip-table ip-objective-crises" data-testid={`${id}-crises`}>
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
        {proxyNote}
      </p>

      <h3 className="ip-h3">{risky}合计占多少，对应 2008 级别跌多少（读数表）</h3>
      <p className="ip-muted">
        {common ? '现在' : '当时'}{risky}约占 {share0(owner.riskyShare)}，其余是现金。把上面的危机回放按比例缩放（现金不涨不跌、各持仓同比例），只是读数，不是建议；买什么、配多少由作者自己决定。
      </p>
      <TableWrap label="仓位与回撤读数" className="ip-table-wrap">
        <table className="ip-table" data-testid={`${id}-sizing`}>
          <thead>
            <tr>
              <th scope="col">{risky}合计</th>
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
    </>
  )
}

/** 一种算法的一句话：过没过线、差多少 */
function verdictText(v: Verdict): string {
  const more = `年化比 SPY ${v.dR >= 0 ? '多' : '少'} ${Math.abs(v.dR).toFixed(1)} 个百分点，最大回撤${v.dD >= 0 ? '深' : '浅'} ${Math.abs(v.dD).toFixed(1)} 个百分点`
  if (v.status === 'guard') return `被护栏挡（${more}，年化少得超过 1 个百分点）`
  const gap = v.dR - v.dD
  return `${OBJ_STATUS_LABEL[v.status]}（${more}，${v.status === 'pass' ? '超出' : '还差'} ${Math.abs(gap).toFixed(1)}）`
}

function headline(o: Owner): string {
  const passed = [o.real, o.pureBeta].filter(v => v.status === 'pass').length
  if (passed === 2) return '两种算法都过线。'
  if (passed === 0) return '两种算法都不过线。'
  return '两种算法结论不一样，不能算稳稳过线。'
}

export function OwnerObjectiveCard({ owner = OWNER_RESCORE, legacy = OBJECTIVE.owner }: { owner?: OwnerRescore; legacy?: Owner }): JSX.Element {
  const both = owner.real.status === 'pass' && owner.pureBeta.status === 'pass'
  const gfc = owner.crises.find(c => c.id === 'gfc2008')
  const deepest = owner.crises.reduce((a, b) => (b.mdd < a.mdd ? b : a))
  const legacyGfc = legacy.crises.find(c => c.id === 'gfc2008')
  const current = rescoreMatches(OWNER_LINES, owner.holdings)
  return (
    <OwnerFold id="ip-owner-objective-title" icon={Target} title="对照目标" className="ip-owner-objective" testId="ip-owner-objective" defaultOpen
      note={`${headline(owner).replace(/。$/, '')}${current ? '' : '；持仓调整过，待重算'}`}>
      <div className={both ? 'ip-stress-line' : 'ip-stress-line is-breached'} data-testid="ip-objective-verdict">
        <p><strong>{headline(owner)}</strong></p>
        <ul className="ip-objective-points">
          <li>按这些股票的真实走势回测：{verdictText(owner.real)}。股票是涨过之后才挑的，Cerebras 上市前还用芯片指数代替，这个结果偏乐观。</li>
          <li>假设没有选股能力、只跟着相近指数走：{verdictText(owner.pureBeta)}。</li>
        </ul>
      </div>
      <p data-testid="ip-objective-worst">
        <strong>最坏大概亏多少：</strong>
        {gfc && <>再来一次 2008，估计最深跌 {dd1(gfc.mdd)}，按 {OWNER_CAPITAL_USD.toLocaleString('en-US')} 美元本金约亏 {usdLoss(gfc.mdd)}（同期 SPY {dd1(gfc.spy)}）。</>}
        {deepest.id !== 'gfc2008' && <>几次危机里最深的是{CRISIS_NAME[deepest.id] ?? deepest.label}，{dd1(deepest.mdd)}，约亏 {usdLoss(deepest.mdd)}。</>}
        如果每只同时跌到自己历史最深，是 {dd1(owner.simultaneousWorst)}，约亏 {usdLoss(owner.simultaneousWorst)}；Cerebras 上市才几个月，它的历史最深还说明不了什么。
      </p>
      <p className="ip-muted">
        目标（2026-12-06 定）：比一直持有标普 500（SPY），年化多出的要大于回撤加深的，年化最多少 1 个百分点。按 {owner.pricesAsOf} 收盘的持仓快照计算，现金约占 {share0(owner.cashWeight)}。
      </p>
      {!current && <p className="ip-muted" data-testid="ip-objective-stale">这次计算之后持仓又调整过，以上数字待重算。</p>}
      <Details foldId="objective-more" className="ip-note" data-testid="ip-objective-more">
        <summary>两种算法对比、危机回放、仓位与回撤读数</summary>
        <ObjectiveDetail
          id="ip-objective"
          owner={owner}
          common={owner.common}
          risky="股票和白银"
          proxyNote="当时还没上市的，用相近指数乘以它自己的波动倍数代替：芯片股用芯片指数，Natera 和 Rocket Lab 用小盘股指数，谷歌用纳指 100，白银用白银期货。2000 年 8 月前没有白银期货数据，按不涨不跌算。这里从 2007 年高点算起、用每天的价格；「风险检查」里的压力测试只看 2008 年内、按周算，用建仓时的金额，代替办法也不同，所以两处数字不会一样。"
        />
      </Details>
      <details className="ip-note" data-testid="ip-objective-legacy">
        <summary>旧组合回顾（{legacy.pricesAsOf}，已换掉）</summary>
        <p data-testid="ip-objective-legacy-verdict">
          {headline(legacy)}真实走势回测：{verdictText(legacy.real)}；只跟着相近指数走：{verdictText(legacy.pureBeta)}。
          {legacyGfc && `2008 级别危机估计最深 ${dd1(legacyGfc.mdd)}，每只同时跌到自己历史最深是 ${dd1(legacy.simultaneousWorst)}。`}
          这是调仓前的持仓快照，只作历史对照。
        </p>
        <ObjectiveDetail
          id="ip-objective-legacy"
          owner={legacy}
          risky="股票和加密资产"
          proxyNote="当时还没上市的（Cerebras、比特币、Rocket Lab、Palantir、SoFi 等）用相近指数 × 自己的 β 代替，比特币用纳指 100 代替只是权宜，实际可能更深。"
        />
      </details>
    </OwnerFold>
  )
}
