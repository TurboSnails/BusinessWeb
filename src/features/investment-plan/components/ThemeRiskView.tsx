import type { OwnerMarks } from '../ownerMarks'
// 「仓位分布与风险」：构成环形图 → 按主题（条数、金额、占比、上限）→ 和 QQQ / SPY 的重合与相关 → 每条的历史波动分档。只读计划文档。
// 默认人民币口径、主题上限存本机；作者持仓传 allowThemeCaps={false}和 currency="USD"（按现价美元市值汇总主题）。
// 传 onThemePick 时，主题表的主题名和「按主题」环形图的图例可点，用来筛选上面的持仓表。
import React, { useMemo, useState } from 'react'
import { cnyPer } from '../../../utils/fx'
import { basisCounts, buildSlices, CASH_SLICE, COMPOSITION_VIEWS, OTHER_SLICE, valueRows, type CompositionView, type PriceInfo, type Slice } from '../composition'
import { comoveTotals } from '../comove'
import { bpsToPercent, fenToYuan } from '../money'
import { parseCapInput, readThemeCaps, writeThemeCaps } from '../themeCaps'
import { selectThemeView, UNTAGGED } from '../themes'
import type { PlanDocument } from '../types'
import { isCalendarDaySymbol, priceSymbolOf, readingFromSeries, VOL_TIER_BOUNDS, VOL_TIER_LABEL, type VolReading } from '../volatility'
import { DIVERSIFY_BENCHMARKS } from '../diversification'
import { CompositionDonuts } from './CompositionDonuts'
import { DiversificationCheck } from './DiversificationCheck'
import { PieChart } from 'lucide-react'
import { OwnerFold } from './OwnerFold'
import { useFxTable, usePriceData } from './usePriceData'
import { TableWrap } from '../../../components/ui'

const pctText = (bps: number | null): string => (bps === null ? '—' : `${bpsToPercent(Math.round(bps / 10) * 10)}%`)
const yuanText = (fen: bigint): string => {
  const [int, frac] = fenToYuan(fen).split('.')
  return `${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
}

const usdText = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`

/** 主题表的一行（人民币或美元口径共用） */
type ThemeLine = {
  tag: string
  count: number
  missing: number
  amountText: string
  /** 占研究持仓（基点） */
  bpsOfResearch: number | null
  /** 占投资资产（基点）；美元口径同占组合 */
  bpsOfInvest: number | null
  capBps: number | null
  over: boolean
}

export function ThemeRiskView({
  doc,
  marks,
  active = true,
  allowThemeCaps = true,
  currency = 'CNY',
  activeTheme = null,
  onThemePick,
}: {
  doc: PlanDocument
  marks?: OwnerMarks
  active?: boolean
  /** 关闭时只汇总主题，不读取或写入本机限额 */
  allowThemeCaps?: boolean
  /** USD：主题表按现价美元市值汇总（占组合），和构成图同一口径 */
  currency?: 'CNY' | 'USD'
  activeTheme?: string | null
  onThemePick?: (theme: string | null) => void
}): JSX.Element {
  const [localCaps, setCaps] = useState<Record<string, number>>(() => allowThemeCaps ? readThemeCaps() : {})
  const caps = useMemo(() => allowThemeCaps ? localCaps : {}, [allowThemeCaps, localCaps])
  const usdMode = currency === 'USD'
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
  // 波动表的「截至」日期：大多数持仓相同，写在表头一次；个别日期不同的才在那一格单独注明
  const volAsOf = useMemo(() => {
    const count = new Map<string, number>()
    for (const r of Object.values(vol.bySymbol)) if (r.state === 'ok') count.set(r.asOf, (count.get(r.asOf) ?? 0) + 1)
    return [...count.entries()].sort((x, y) => y[1] - x[1] || y[0].localeCompare(x[0]))[0]?.[0] ?? null
  }, [vol.bySymbol])

  // 构成饼图：份额 × 最新收盘价 → 记录的美元金额 → 人民币市值按美元汇率折算
  const lastPrices = useMemo(() => {
    const out: Record<string, PriceInfo> = {}
    for (const [sym, ser] of Object.entries(prices.book)) out[sym] = { last: ser.adjClose[ser.adjClose.length - 1], name: prices.names[sym] }
    for (const [sym, name] of Object.entries(prices.names)) if (!out[sym]) out[sym] = { last: NaN, name }
    if (marks) for (const [code, last] of Object.entries(marks.prices)) out[code] = { last, name: prices.names[code] }
    return out
  }, [prices.book, prices.names, marks])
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

  const lines: ThemeLine[] = useMemo(() => {
    if (!usdMode)
      return view.themes.map(t => ({
        tag: t.tag,
        count: t.count,
        missing: t.missing,
        amountText: t.missing === t.count ? '—' : yuanText(t.fen),
        bpsOfResearch: t.missing === t.count ? null : t.bpsOfResearch,
        bpsOfInvest: t.missing === t.count ? null : t.bpsOfInvest,
        capBps: t.capBps,
        over: t.over,
      }))
    const total = composition.rows.reduce((a, r) => a + r.usd, 0)
    const map = new Map<string, { usd: number; count: number }>()
    for (const r of composition.rows)
      for (const t of r.row.riskTags.length ? r.row.riskTags : [UNTAGGED]) {
        const g = map.get(t) ?? { usd: 0, count: 0 }
        g.usd += r.usd
        g.count++
        map.set(t, g)
      }
    return [...map.entries()]
      .sort((a, b) => (a[0] === UNTAGGED ? 1 : b[0] === UNTAGGED ? -1 : b[1].usd - a[1].usd))
      .map(([tag, g]) => {
        const bps = total > 0 ? Math.round((g.usd / total) * 10000) : null
        const capBps = tag !== UNTAGGED && Number.isFinite(caps[tag]) ? caps[tag] : null
        return { tag, count: g.count, missing: 0, amountText: usdText(g.usd), bpsOfResearch: bps, bpsOfInvest: bps, capBps, over: capBps !== null && bps !== null && bps > capBps }
      })
  }, [usdMode, view.themes, composition.rows, caps])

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
          仓位分布与风险
        </h2>
        <p className="ip-muted" role="status">
          {view.researchTotalOnly
            ? '持仓只记了合计金额，拆不出主题。在「我的持仓与收益」里逐条记录或批量粘贴清单后，这里按主题汇总。'
            : '还没有持仓。在「我的持仓与收益」里批量粘贴清单或逐条添加，并给每条标上主题。'}
        </p>
      </section>
    )
  }

  const overLines = lines.filter(t => t.over)
  const pctOf = (bps: number | null): string => (bps === null ? '—' : `${(bps / 100).toFixed(1)}%`)
  const shareText = usdMode ? pctOf : pctText
  const themeName = (tag: string): string => (tag === UNTAGGED ? '未标主题' : tag)
  const usdTotal = composition.rows.reduce((a, r) => a + r.usd, 0)
  const usdShareOf = new Map(composition.rows.map(r => [r.id, usdTotal > 0 ? Math.round((r.usd / usdTotal) * 10000) : null]))
  const positionShare = (p: (typeof view.positions)[number]): string =>
    usdMode ? pctOf(usdShareOf.get(p.id) ?? null) : p.fen === null ? '没填金额' : pctText(p.bpsOfInvest)
  // 会一起跌的题材合并看：只对作者持仓（美元口径），本机计划的题材名由用户自己起
  const together = usdMode ? comoveTotals(lines.map(t => ({ theme: t.tag, share: (t.bpsOfInvest ?? 0) / 100 }))) : []
  const themeTable = (
    <>
      {together.map(g => (
        <p key={g.label} className={g.total > g.limit ? 'ip-stress-line is-breached' : 'ip-stress-line'} data-testid="ip-comove">
          <strong>{g.label}会一起跌，合起来占 {g.total.toFixed(1)}%。</strong>
          {g.total > g.limit ? `已经超过 ${g.limit}% 这条线，先不再加；不用因此卖出。` : `还没到 ${g.limit}%，到了就不再加。`}
        </p>
      ))}
      {overLines.length > 0 && (
        <p className="ip-warn" role="status">
          有 {overLines.length} 个主题超过你设的上限（按占投资资产比较）：
          {overLines.map(t => `${themeName(t.tag)} ${shareText(t.bpsOfInvest)}（上限 ${t.capBps !== null ? bpsToPercent(t.capBps) : '—'}%）`).join('、')}。
        </p>
      )}
      <TableWrap label="按主题敞口" className="ip-table-wrap">
        <table className="ip-table ip-theme-table ip-stack-table ip-compact-cards">
          <caption>
            按主题
            {onThemePick && <span className="ip-caption-note">点主题名只看这类持仓</span>}
          </caption>
          <thead>
            <tr>
              <th scope="col">主题</th>
              <th scope="col" className="ip-num">条数</th>
              <th scope="col" className="ip-num">{usdMode ? '市值（美元）' : '金额（元）'}</th>
              {usdMode ? (
                <th scope="col" className="ip-num">占组合</th>
              ) : (
                <>
                  <th scope="col">占研究持仓</th>
                  <th scope="col">占投资资产</th>
                </>
              )}
              {allowThemeCaps && <th scope="col">上限（占投资资产 %）</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map(t => (
              <tr key={t.tag || '__untagged'} className={t.over ? 'is-over' : undefined} data-testid={`ip-theme-${t.tag || 'untagged'}`}>
                <th scope="row">
                  {onThemePick && t.tag !== UNTAGGED ? (
                    <button
                      type="button"
                      className="ip-tag-btn ip-tag-btn--row"
                      aria-pressed={activeTheme === t.tag}
                      aria-label={`筛选持仓：只看「${t.tag}」`}
                      onClick={() => onThemePick(activeTheme === t.tag ? null : t.tag)}
                    >
                      {t.tag}
                    </button>
                  ) : (
                    themeName(t.tag)
                  )}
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
                <td className="ip-num" data-label={usdMode ? '市值（美元）' : '金额（元）'}>{t.amountText}</td>
                {usdMode ? (
                  <td className="ip-num" data-label="占组合">{shareText(t.bpsOfInvest)}</td>
                ) : (
                  <>
                    <td className="ip-num" data-label="占研究持仓">{pctText(t.bpsOfResearch)}</td>
                    <td className="ip-num" data-label="占投资资产">{pctText(t.bpsOfInvest)}</td>
                  </>
                )}
                {allowThemeCaps && <td data-label="上限（%）">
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
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {capError && (
        <p className="ip-error" role="alert">
          {capError}
        </p>
      )}
      {!usdMode && view.investFen === 0n && <p className="ip-muted">还没有填金额，先看条数；填了金额后显示金额与占比。</p>}
      {!usdMode && (view.missingResearch.length > 0 || view.coreIncomplete) && view.investFen > 0n && (
        <p className="ip-muted">
          {view.missingResearch.length > 0 ? `还没填金额、没计入：${view.missingResearch.join('、')}。` : ''}
          {view.coreIncomplete ? '配置类别还有没填金额的，投资资产偏小，占比会偏高。' : ''}
        </p>
      )}
      <details className="ip-note">
        <summary>说明</summary>
        {usdMode ? (
          <p>
            按每条持仓的「主题标签」分组，市值和上面的构成图同一口径（份额 × 最新报价，现金按记录金额），占组合 = 本主题市值 ÷ 全部持仓市值（含现金）。
            {view.multiTagged ? ' 有持仓同时标了多个主题，它的市值在每个主题里都算一次，所以各主题占比相加会超过 100%。' : ''}
          </p>
        ) : (
          <p>
            按每条研究持仓的「主题标签」分组。占投资资产 = 本主题金额 ÷（配置类别 + 研究持仓），应急备用金不算，与组合视图同一口径。
            {view.multiTagged ? ' 有持仓同时标了多个主题，它的金额在每个主题里都算一次，所以各主题占比相加会超过 100%。' : ''}
          </p>
        )}
        {allowThemeCaps && <p>主题上限只在这台设备的浏览器里提醒，不随计划同步或备份。</p>}
      </details>
    </>
  )

  // 一句结论：最大的主题（不含现金）和超高波动档各占多少
  const top = composition.slices.theme.filter(s => s.key !== CASH_SLICE && s.key !== OTHER_SLICE).sort((a, b) => b.share - a.share)[0]
  const wild = composition.slices.vol.find(s => s.label === VOL_TIER_LABEL.high)
  const volKnown = Object.values(vol.bySymbol).some(r => r.state === 'ok')
  const over = together.find(g => g.total > g.limit)
  const note = pricesPending ? '正在载入收盘价…'
    : !top ? '还没有可计算金额的持仓'
      : `${over ? `${over.label}合计 ${over.total.toFixed(1)}%，超过 ${over.limit}%，先不再加；` : `${top.label}占 ${top.pctText}%，`}${!volKnown ? '波动数据暂缺' : wild ? `${wild.label}波动档占 ${wild.pctText}%` : '没有超高波动的持仓'}`

  return (
    <OwnerFold id="ip-themes-title" icon={PieChart} title="集中度" note={note} className="ip-themes">
      <div className="ip-composition" data-testid="ip-composition">
        <h3 className="ip-h3">持仓构成</h3>
        {pricesPending ? (
          <p className="ip-muted" role="status">正在载入收盘价…</p>
        ) : composition.rows.length ? (
          <>
            <CompositionDonuts
              slices={composition.slices}
              picked={onThemePick ? { theme: activeTheme } : undefined}
              onPick={onThemePick ? (v, key) => v === 'theme' && onThemePick(key) : undefined}
            />
            <details className="ip-note">
              <summary>说明</summary>
              <p>
                口径：
                {composition.basis.market ? `${composition.basis.market} 条按现价市值（份额 × 最新报价，和组合跟踪同一份价格）` : ''}
                {composition.basis.market && composition.basis.recorded ? '，' : ''}
                {composition.basis.recorded ? `${composition.basis.recorded} 条按记录的金额（美元原币，或人民币市值按 1 美元 = ${usdCny ? usdCny.toFixed(4) : '—'} 元折算）` : ''}
                。占比都是占持仓合计；低于 2% 的几类并成「其他」（现金单列）。
                {composition.multi ? ' 标了多个主题的持仓，饼图只按第一个主题算，各片相加正好 100%；下面的主题表仍每个主题都算一次。' : ''}
                {composition.skipped.length ? ` 没有金额、未计入：${composition.skipped.join('、')}。` : ''}
              </p>
            </details>
          </>
        ) : (
          <p className="ip-muted">还没有可计算金额的研究持仓（记份额或金额后显示构成）。</p>
        )}
      </div>
      {themeTable}
      {!pricesPending && composition.rows.length > 0 && (
        <DiversificationCheck
          rows={composition.rows}
          themeSlices={composition.slices.theme}
          book={prices.book}
          pricesDone={!pricesPending}
          active={active}
        />
      )}

      <TableWrap label="历史波动明细" className="ip-table-wrap">
        <table className="ip-table ip-vol-table ip-stack-table">
          <caption>
            每条持仓的历史波动
            {volAsOf ? <span className="ip-caption-note">截至 {volAsOf}</span> : null}
          </caption>
          <thead>
            <tr>
              <th scope="col">持仓</th>
              <th scope="col">主题</th>
              <th scope="col">{usdMode ? '占组合' : '占投资资产'}</th>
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
                  <td className="ip-num" data-label={usdMode ? '占组合' : '占投资资产'}>{positionShare(p)}</td>
                  <td className="ip-num" data-label="近一年波动">
                    {loading ? '载入中…' : r?.state === 'ok' ? `${(r.vol * 100).toFixed(1)}%${r.asOf !== volAsOf ? `（截至 ${r.asOf}）` : ''}` : '暂无'}
                  </td>
                  <td className={r?.state === 'ok' ? `ip-tier ip-tier--${r.tier}` : 'ip-tier'} data-label="波动分档">
                    {loading ? '—' : r?.state === 'ok' ? VOL_TIER_LABEL[r.tier] : '暂无'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <details className="ip-note">
        <summary>说明</summary>
        <p>
          波动 = 最近约一年（252 个交易日）日收益的标准差年化，用本站已有的美股复权收盘价；分档线：低于 {VOL_TIER_BOUNDS.mid * 100}% 为低、
          {VOL_TIER_BOUNDS.mid * 100}%–{VOL_TIER_BOUNDS.high * 100}% 为中、{VOL_TIER_BOUNDS.high * 100}% 及以上为超高。
          比特币用本站的 BTC-USD 日线（7 天都有，按近 365 天年化）。本站没有价格数据的（港股、A 股、未收录的美股、比特币以外的加密资产、实物黄金白银等）显示「暂无」，不拿相似标的顶替。
          分档只描述过去一年的价格起伏，不预测未来，也不是买卖建议。
        </p>
      </details>
    </OwnerFold>
  )
}
