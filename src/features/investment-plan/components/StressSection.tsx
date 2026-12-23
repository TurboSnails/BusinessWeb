// 历史情景压力测试：把持仓按当前金额放回过去的危机窗口。研究持仓用自己的复权收盘价（portfolio-prices），
// 价格覆盖不到的窗口按「市场宽基 × beta」近似，并列出直接按宽基 1 倍的旧算法作对照；现金不涨不跌。「我的计划」组合视图与作者持仓共用。只读。
import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { OWNER_LINES } from '../ownerPortfolio'
import { OWNER_RESCORE, rescoreMatches } from '../ownerRescore'
import { selectStress, type BetaRow } from '../exposure'
import { BETA_BENCHMARK } from '../exposureBeta'
import { isCashRow } from '../tracking'
import { priceSymbolOf } from '../volatility'
import type { PlanDocument } from '../types'
import { checkDrawdownLine, type DrawdownLineCheck, type StressResult } from '../../plan/stressTest'
import { usePriceData, type PriceData } from './usePriceData'
import { TableWrap } from '../../../components/ui'
import { Activity } from 'lucide-react'
import { OwnerFold } from './OwnerFold'

/** 作者持仓放回几次历史大跌，最深的一次（mdd 是 −% 数）；之后调过仓、还没重算时返回 null */
export function ownerWorstReplay(): { label: string; mdd: number } | null {
  if (!rescoreMatches(OWNER_LINES)) return null
  return OWNER_RESCORE.crises.reduce((a, b) => (b.mdd < a.mdd ? b : a))
}

const signed = (n: number | null): string => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(1)}%`)

/** 有自己价格、但价格覆盖不到这个窗口而按宽基近似的个股（全程近似的另在说明里列） */
const stockProxied = (r: StressResult, alwaysProxied: ReadonlySet<string>): string[] =>
  r.proxied.filter(([name]) => !alwaysProxied.has(name)).map(([name, proxy]) => `${name}→${proxy}`)

/** 表里的「数据覆盖」只给一句短的；逐只的近似明细放在表下「说明」里 */
function coverageText(r: StressResult): string {
  if (r.portfolioReturn == null) return '无数据'
  const parts = [`${Math.round(r.coverage * 100)}%`]
  if (r.proxied.length) parts.push(`${r.proxied.length} 只按宽基近似`)
  if (r.unmatched.length) parts.push(`认不出：${r.unmatched.join('、')}`)
  if (r.noData.length) parts.push(`${r.noData.join('、')}当时无数据`)
  return parts.join('，')
}

const drop = (n: number | null): string => (n == null ? '—' : `−${(n * 100).toFixed(1)}%`)

/** 一只近似个股的倍数说明 */
function betaText(b: BetaRow): string {
  const times = `${b.name}：${b.proxy}的 ${b.beta.toFixed(1)} 倍`
  if (b.raw == null) return `${times}（没有足够的价格可估，用保守值，误差可能很大）`
  // 实际倍数和估计值不同：被上下限或保守值改过，把原始估计也写出来
  const raw = Math.abs(b.raw - b.beta) > 1e-9 ? `，原始估计 ${b.raw.toFixed(1)} 倍` : ''
  if (b.basis === 'estimated') return `${times}（按最近 ${b.weeks} 周估算${raw}）`
  return `${times}（只有 ${b.weeks} 周数据${raw}，样本短，误差可能很大）`
}

const pct0 = (n: number): string => `${Math.round(n * 100)}%`

/**
 * drawdownLine：回撤线（如 0.25）。给了就标出超线的情景，并按最深一次同比例缩小粗算非现金部分的上限。
 */
/** 情景压力测试与回撤线检查（StressSection 与「仓位控制建议」共用；价格读取有会话缓存，两处调用只下载一次） */
export function useStressCheck(doc: PlanDocument, drawdownLine?: number): { stress: ReturnType<typeof selectStress>; line: DrawdownLineCheck | null; prices: PriceData } {
  const symbols = useMemo(() => {
    const own = doc.research.map(r => priceSymbolOf(r)).filter((s): s is string => !!s)
    return own.length ? [...own, BETA_BENCHMARK] : own
  }, [doc.research])
  const prices = usePriceData(symbols, symbols.length > 0)
  const stress = useMemo(() => selectStress(doc, row => {
    if (isCashRow(row)) return 'cash'
    const sym = priceSymbolOf(row)
    return sym ? prices.book[sym] ?? null : null
  }, prices.book[BETA_BENCHMARK] ?? null), [doc, prices.book])
  const line = stress && drawdownLine != null ? checkDrawdownLine(stress.results, drawdownLine) : null
  return { stress, line, prices }
}

export function StressSection({ doc, title, drawdownLine, fold }: {
  doc: PlanDocument
  title?: React.ReactNode
  drawdownLine?: number
  /** 收成一行标题加结论（我的持仓）；不给就照原样平铺（本机计划） */
  fold?: { id: string; title: string }
}): JSX.Element | null {
  const { stress, line, prices } = useStressCheck(doc, drawdownLine)
  if (!stress) return null
  const alwaysProxied = new Set(stress.proxied.map(p => p.name))
  const worst = stress.results.reduce((w, r, i) => ((r.maxDrawdown ?? 0) > (stress.results[w].maxDrawdown ?? 0) ? i : w), 0)
  const rough = stress.betas.filter(b => b.basis !== 'estimated')
  title ??= <h3 className="ip-h3">如果历史重演：按当前金额放回过去的危机</h3>
  const deepest = stress.results[worst]
  const note = prices.status === 'loading' ? '正在载入历史价格…'
    : deepest?.maxDrawdown == null ? '历史价格不足，暂时算不出'
      : `放回「${deepest.scenario.name}」，最大回撤约 ${drop(deepest.maxDrawdown)}${prices.status === 'error' ? '；价格没有载入，按宽基近似' : ''}`
  // 这里的情景没有 2000–02 年；「对照目标」里有，而且更深。只有作者持仓（fold）算过
  const worse = fold ? ownerWorstReplay() : null
  const deeper = worse && deepest?.maxDrawdown != null && -worse.mdd / 100 > deepest.maxDrawdown ? worse : null
  const body = (
    <div className="ip-stress">
      {title}
      {deeper && (
        <p className="ip-stress-line is-breached" data-testid="ip-stress-deeper">
          下面的表没有包括 {deeper.label}。那次更深，估计最多跌 {Math.abs(deeper.mdd).toFixed(1)}%。<Link to="#ip-owner-objective-title">看「对照目标」里的算法</Link>
        </p>
      )}
      <p className="ip-muted">期初按金额买入、窗口内不再平衡；当时还没有价格的个股，按所在市场的宽基近似，并按它平时比宽基波动大多少来放大。历史回放不是预测，也不是最坏情形。</p>
      {prices.status === 'loading' && <p className="ip-muted" role="status">正在载入个股历史价格，载入前先按宽基的保守倍数近似显示…</p>}
      {prices.status !== 'loading' && stress.betas.length > 0 && (
        <p className="ip-stress-compare" data-testid="ip-stress-compare">
          {deeper ? '表里' : ''}最深一次是「{stress.results[worst].scenario.name}」：<strong>{drop(stress.results[worst].maxDrawdown)}</strong>。
          {drop(stress.results[worst].maxDrawdown) !== drop(stress.baseline[worst].maxDrawdown) && `如果像原算法那样把这些个股直接当成宽基，只会显示 ${drop(stress.baseline[worst].maxDrawdown)}，低估了风险。`}
          {rough.length > 0 && `${rough.map(b => b.name).join('、')} 上市时间短或缺少价格，倍数很不可靠，这部分误差大。`}
        </p>
      )}
      <TableWrap label="危机回放模拟" className="ip-table-wrap">
        <table className="ip-table ip-stress-table">
          <thead>
            <tr>
              <th scope="col">情景</th>
              <th scope="col">窗口</th>
              <th scope="col">组合涨跌</th>
              <th scope="col">最大回撤</th>
              {stress.betas.length > 0 && <th scope="col">原算法（宽基 1 倍）</th>}
              <th scope="col">数据覆盖</th>
            </tr>
          </thead>
          <tbody>
            {stress.results.map((r, i) => (
              <tr key={r.scenario.id}>
                <th scope="row">{r.scenario.name}</th>
                <td className="ip-muted">
                  {r.scenario.start} ~ {r.scenario.end}
                </td>
                <td className={r.portfolioReturn == null ? undefined : r.portfolioReturn < 0 ? 'is-down' : 'is-up'}>
                  {signed(r.portfolioReturn)}
                </td>
                <td className={line && r.maxDrawdown != null && r.maxDrawdown > line.line ? 'ip-stress-breach' : undefined}>
                    {r.maxDrawdown == null ? '—' : `−${(r.maxDrawdown * 100).toFixed(1)}%`}
                    {line && r.maxDrawdown != null && r.maxDrawdown > line.line && <small>超 {pct0(line.line)} 线</small>}
                  </td>
                {stress.betas.length > 0 && <td className="ip-muted ip-stress-base">{drop(stress.baseline[i].maxDrawdown)}</td>}
                <td className="ip-muted ip-stress-cover">{coverageText(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {line && (
        <p className={line.breached.length ? 'ip-stress-line is-breached' : 'ip-stress-line'} data-testid="ip-stress-line">
          {line.breached.length === 0
            ? `${stress.results.length} 个情景的最大回撤都在 ${pct0(line.line)} 回撤线以内。`
            : `${line.breached.length} / ${stress.results.length} 个情景的最大回撤超过 ${pct0(line.line)} 回撤线，最深是「${line.worst!.scenario.name}」−${(line.worst!.maxDrawdown! * 100).toFixed(1)}%。`
              + (line.riskyShareForLine != null && line.riskyShare != null
                ? `按这一次同比例粗算：股票和加密资产合计从约 ${pct0(line.riskyShare)} 降到约 ${pct0(line.riskyShareForLine)}（其余为现金或短债），这次的回撤才大致落在线内。`
                : '')}
          {line.breached.length > 0 && ' 粗算假设现金不涨不跌、各持仓按同比例缩小；只是对照历史的检查，不是买卖指令。'}
        </p>
      )}
      <details className="ip-note" data-testid="ip-stress-notes">
        <summary>说明与近似明细</summary>
        <p>
          窗口事先固定，不按结果挑选。研究持仓用它自己的复权收盘价（价格文件自 2007 年起）；价格覆盖不到那段时间的，用所在市场宽基每一期的涨跌乘以倍数，再逐期累计。其他资产在窗口开始时还没有数据就不替代，只算有数据的部分。
        </p>
        <p>
          倍数怎么来：用这只股票和标普 500 最近两年（最多 104 周）的周涨跌估算，停牌和断档的周不用；不满 52 周的不低于保守值 2 倍，不满 26 周或没有价格的直接用 2 倍（按恒生科技近似的用 1.5 倍）；一律限制在 1 到 3 倍之间。规则事先定好，不按结果调整。
          倍数只反映它跟着大盘走的部分，公司自己出问题时会跌得更多。
        </p>
        {stress.betas.length > 0 && <ul data-testid="ip-stress-betas">{stress.betas.map(b => <li key={b.name}>{betaText(b)}</li>)}</ul>}
        {stress.proxied.length > 0 && <p>没有自己历史价格、全程近似：{stress.proxied.map(p => `${p.name}→${p.proxy}`).join('、')}。</p>}
        {stress.results.some(r => stockProxied(r, alwaysProxied).length > 0) && (
          <ul data-testid="ip-stress-proxied">
            {stress.results.map(r => {
              const list = stockProxied(r, alwaysProxied)
              return list.length ? (
                <li key={r.scenario.id}>
                  {r.scenario.name}：{r.own.length} 只用自身价格；没有当时的价格、按宽基近似：{list.join('、')}
                </li>
              ) : null
            })}
          </ul>
        )}
        <p>
          个股为复权收盘价（含分红），红利、标普500、沪深300为全收益，国债指数含利息，黄金为 ETF 收盘价，恒生科技为价格指数；均未计汇率与交易成本；回撤按周采样，会略低估日内回撤。
        </p>
      </details>
    </div>
  )
  return fold ? <OwnerFold id={fold.id} icon={Activity} title={fold.title} note={deeper ? `${note}；${deeper.label}更深，约 ${drop(-deeper.mdd / 100)}` : note} className="ip-owner-stress" defaultOpen>{body}</OwnerFold> : body
}
