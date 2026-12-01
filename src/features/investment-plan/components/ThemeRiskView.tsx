// 研究持仓：按主题看仓位（条数、金额、占研究持仓 / 占投资资产）+ 本机主题上限 + 每条的历史波动分档。只读计划文档。
import React, { useMemo, useState } from 'react'
import { cnyPer } from '../../../utils/fx'
import { basisCounts, buildSlices, COMPOSITION_VIEWS, valueRows, type CompositionView, type PriceInfo, type Slice } from '../composition'
import { bpsToPercent, fenToYuan } from '../money'
import { parseCapInput, readThemeCaps, writeThemeCaps } from '../themeCaps'
import { selectThemeView, UNTAGGED } from '../themes'
import type { PlanDocument } from '../types'
import { isCalendarDaySymbol, priceSymbolOf, readingFromSeries, VOL_TIER_BOUNDS, VOL_TIER_LABEL, type VolReading } from '../volatility'
import { DIVERSIFY_BENCHMARKS } from '../diversification'
import { CompositionDonuts } from './CompositionDonuts'
import { DiversificationCheck } from './DiversificationCheck'
import { useFxTable, usePriceData } from './usePriceData'

const pctText = (bps: number | null): string => (bps === null ? '—' : `${bpsToPercent(Math.round(bps / 10) * 10)}%`)
const yuanText = (fen: bigint): string => {
  const [int, frac] = fenToYuan(fen).split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
}

export function ThemeRiskView({ doc, active = true }: { doc: PlanDocument; active?: boolean }): JSX.Element {
  const [caps, setCaps] = useState<Record<string, number>>(() => readThemeCaps())
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [capError, setCapError] = useState('')
  const view = selectThemeView(doc, caps)
  const symbols = useMemo(
    () => [...new Set(doc.research.map(priceSymbolOf).filter((s): s is string => !!s))].sort(),
    [doc.research],
  )
  // QQQ / SPY 的收盘价给「虚假分散」检查算相关系数（没有美股代码时不拉，相关性显示暂无）
  const prices = usePriceData([...symbols, ...DIVERSIFY_BENCHMARKS], active && symbols.length > 0)
  const vol = useMemo(() => {
    const bySymbol: Record<string, VolReading> = {}
    if (prices.status === 'done' || prices.status === 'error')
      for (const s of symbols) bySymbol[s] = readingFromSeries(prices.book[s], isCalendarDaySymbol(s))
    return { status: prices.status === 'done' || prices.status === 'error' ? 'done' : 'loading', bySymbol }
  }, [prices, symbols])

  // 构成饼图：份额 × 最新收盘价 → 记录的美元金额 → 人民币市值按美元汇率折算
  const lastPrices = useMemo(() => {
    const out: Record<string, PriceInfo> = {}
    for (const [sym, ser] of Object.entries(prices.book)) out[sym] = { last: ser.adjClose[ser.adjClose.length - 1], name: prices.names[sym] }
    for (const [sym, name] of Object.entries(prices.names)) if (!out[sym]) out[sym] = { last: NaN, name }
    return out
  }, [prices.book, prices.names])
  const rowFxUsd = doc.research.find(r => r.holding?.currency === 'USD' && r.holding.fx)?.holding?.fx?.rate
  const needFx = active && !rowFxUsd && doc.research.some(r => r.mark.value && !(r.holding?.currency === 'USD' && r.holding.amount))
  const fxTable = useFxTable(needFx)
  const usdCny = rowFxUsd ? Number(rowFxUsd) : fxTable.data ? cnyPer(fxTable.data, 'USD')?.cny ?? null : null
  const composition = useMemo(() => {
    const { rows, skipped } = valueRows(doc.research, lastPrices, usdCny)
    const slices = Object.fromEntries(COMPOSITION_VIEWS.map(v => [v, buildSlices(v, rows, vol.bySymbol, lastPrices)])) as Record<CompositionView, Slice[]>
    return { rows, skipped, slices, basis: basisCounts(rows), multi: doc.research.some(r => r.riskTags.length > 1) }
  }, [doc.research, lastPrices, usdCny, vol.bySymbol])
  const pricesPending = symbols.length > 0 && vol.status !== 'done'

  const commitCap = (tag: string, raw: string): void => {
    const p = parseCapInput(raw)
    if (!p.ok) {
      setCapError(`「${tag}」的上限须为 0.01%–100%，最多两位小数`)
      return
    }
    setCapError('')
    const next = { ...caps }
    if (p.bps === null) delete next[tag]
    else next[tag] = p.bps
    setCaps(next)
    setDrafts(d => {
      const n = { ...d }
      delete n[tag]
      return n
    })
    if (!writeThemeCaps(next)) setCapError('这台设备的浏览器存储不可用，上限只在本次打开期间有效')
  }

  if (!doc.research.length) {
    return (
      <section className="ip-themes" aria-labelledby="ip-themes-title">
        <h2 id="ip-themes-title" className="ip-h2">
          研究持仓：主题与波动
        </h2>
        <p className="ip-muted" role="status">
          {view.researchTotalOnly
            ? '研究持仓只记了合计金额，拆不出主题。逐条记录（或在「配置类别」里批量粘贴清单）后，这里按主题汇总。'
            : '还没有研究持仓。在「配置类别 → 主动（研究）持仓」里逐条添加或批量粘贴清单，并给每条标上主题。'}
        </p>
      </section>
    )
  }

  const overCount = view.themes.filter(t => t.over).length
  return (
    <section className="ip-themes" aria-labelledby="ip-themes-title">
      <h2 id="ip-themes-title" className="ip-h2">
        研究持仓：主题与波动
      </h2>
      <div className="ip-composition" data-testid="ip-composition">
        <h3 className="ip-h3">研究持仓构成</h3>
        {pricesPending ? (
          <p className="ip-muted" role="status">正在载入收盘价…</p>
        ) : composition.rows.length ? (
          <>
            <CompositionDonuts slices={composition.slices} />
            <p className="ip-muted">
              口径：
              {composition.basis.market ? `${composition.basis.market} 条按现价市值（份额 × 最新收盘价，和组合跟踪同一份价格）` : ''}
              {composition.basis.market && composition.basis.recorded ? '，' : ''}
              {composition.basis.recorded ? `${composition.basis.recorded} 条按记录的金额（美元原币，或人民币市值按 1 美元 = ${usdCny ? usdCny.toFixed(4) : '—'} 元折算）` : ''}
              。占比都是占研究持仓合计；低于 2% 的几类并成「其他」（现金单列）。
              {composition.multi ? ' 标了多个主题的持仓，饼图只按第一个主题算，各片相加正好 100%；下面的主题表仍每个主题都算一次。' : ''}
              {composition.skipped.length ? ` 没有金额、未计入：${composition.skipped.join('、')}。` : ''}
            </p>
          </>
        ) : (
          <p className="ip-muted">还没有可计算金额的研究持仓（记份额或金额后显示构成）。</p>
        )}
      </div>
      {!pricesPending && composition.rows.length > 0 && (
        <DiversificationCheck
          rows={composition.rows}
          themeSlices={composition.slices.theme}
          book={prices.book}
          pricesDone={!pricesPending}
          active={active}
        />
      )}
      <p className="ip-muted">
        按每条研究持仓的「主题标签」分组。占投资资产 = 本主题金额 ÷（配置类别 + 研究持仓），应急备用金不算，与组合视图同一口径。
        {view.multiTagged ? ' 有持仓同时标了多个主题，它的金额在每个主题里都算一次，所以各主题占比相加会超过 100%。' : ''}
      </p>
      {view.investFen === 0n && <p className="ip-muted">还没有填金额，先看条数；填了金额后显示金额与占比。</p>}
      {(view.missingResearch.length > 0 || view.coreIncomplete) && view.investFen > 0n && (
        <p className="ip-muted">
          {view.missingResearch.length > 0 ? `还没填金额、没计入：${view.missingResearch.join('、')}。` : ''}
          {view.coreIncomplete ? '配置类别还有没填金额的，投资资产偏小，占比会偏高。' : ''}
        </p>
      )}
      {overCount > 0 && (
        <p className="ip-warn" role="status">
          有 {overCount} 个主题超过你设的上限（按占投资资产比较）。
        </p>
      )}
      <div className="ip-table-wrap">
        <table className="ip-table ip-theme-table ip-stack-table">
          <caption>按主题</caption>
          <thead>
            <tr>
              <th scope="col">主题</th>
              <th scope="col">条数</th>
              <th scope="col">金额（元）</th>
              <th scope="col">占研究持仓</th>
              <th scope="col">占投资资产</th>
              <th scope="col">上限（占投资资产 %）</th>
            </tr>
          </thead>
          <tbody>
            {view.themes.map(t => (
              <tr key={t.tag || '__untagged'} className={t.over ? 'is-over' : undefined} data-testid={`ip-theme-${t.tag || 'untagged'}`}>
                <th scope="row">
                  {t.tag === UNTAGGED ? '未标主题' : t.tag}
                  {t.over && t.capBps !== null && t.bpsOfInvest !== null && (
                    <span className="ip-theme-over">
                      超上限 {bpsToPercent(Math.round((t.bpsOfInvest - t.capBps) / 10) * 10)} 个百分点
                    </span>
                  )}
                </th>
                <td className="ip-num" data-label="条数">
                  {t.count}
                  {t.missing ? <span className="ip-muted">（{t.missing} 条没填金额）</span> : null}
                </td>
                <td className="ip-num" data-label="金额（元）">{t.missing === t.count ? '—' : yuanText(t.fen)}</td>
                <td className="ip-num" data-label="占研究持仓">{t.missing === t.count ? '—' : pctText(t.bpsOfResearch)}</td>
                <td className="ip-num" data-label="占投资资产">{t.missing === t.count ? '—' : pctText(t.bpsOfInvest)}</td>
                <td data-label="上限（%）">
                  {t.tag === UNTAGGED ? (
                    <span className="ip-muted">—</span>
                  ) : (
                    <input
                      className="ip-cap-input"
                      inputMode="decimal"
                      aria-label={`「${t.tag}」上限（占投资资产 %）`}
                      placeholder="未设"
                      value={drafts[t.tag] ?? (t.capBps !== null ? bpsToPercent(t.capBps) : '')}
                      onChange={e => setDrafts(d => ({ ...d, [t.tag]: e.target.value }))}
                      onBlur={e => commitCap(t.tag, e.target.value)}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {capError && (
        <p className="ip-error" role="alert">
          {capError}
        </p>
      )}
      <p className="ip-muted">
        主题上限是你给自己定的提醒线，只存在这台设备的浏览器里：不写进计划文档，不随云同步、不进备份文件，换设备需要重填。
      </p>

      <div className="ip-table-wrap">
        <table className="ip-table ip-vol-table ip-stack-table">
          <caption>每条持仓的历史波动</caption>
          <thead>
            <tr>
              <th scope="col">持仓</th>
              <th scope="col">主题</th>
              <th scope="col">占投资资产</th>
              <th scope="col">近一年波动（年化）</th>
              <th scope="col">波动分档</th>
            </tr>
          </thead>
          <tbody>
            {view.positions.map(p => {
              const sym = priceSymbolOf(p.row)
              const r = sym ? vol.bySymbol[sym] : undefined
              const loading = !!sym && vol.status !== 'done'
              return (
                <tr key={p.id}>
                  <th scope="row">{p.label}</th>
                  <td data-label="主题">{p.tags.length ? p.tags.join('、') : <span className="ip-muted">未标</span>}</td>
                  <td className="ip-num" data-label="占投资资产">{p.fen === null ? '没填金额' : pctText(p.bpsOfInvest)}</td>
                  <td className="ip-num" data-label="近一年波动">
                    {loading ? '载入中…' : r?.state === 'ok' ? `${(r.vol * 100).toFixed(1)}%（截至 ${r.asOf}）` : '暂无'}
                  </td>
                  <td className={r?.state === 'ok' ? `ip-tier ip-tier--${r.tier}` : 'ip-tier'} data-label="波动分档">
                    {loading ? '—' : r?.state === 'ok' ? VOL_TIER_LABEL[r.tier] : '暂无'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="ip-muted">
        波动 = 最近约一年（252 个交易日）日收益的标准差年化，用本站已有的美股复权收盘价；分档线：低于 {VOL_TIER_BOUNDS.mid * 100}% 为低、
        {VOL_TIER_BOUNDS.mid * 100}%–{VOL_TIER_BOUNDS.high * 100}% 为中、{VOL_TIER_BOUNDS.high * 100}% 及以上为超高。
        比特币用本站的 BTC-USD 日线（7 天都有，按近 365 天年化）。本站没有价格数据的（港股、A 股、未收录的美股、比特币以外的加密资产、实物黄金白银等）显示「暂无」，不拿相似标的顶替。
        分档只描述过去一年的价格起伏，不预测未来，也不是买卖建议。
      </p>
    </section>
  )
}
