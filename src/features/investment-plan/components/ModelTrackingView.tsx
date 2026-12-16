import { sumProfit, withProfit, type Profit, type ProfitRow } from '../ownerProfit'
import type { OwnerMarks } from '../ownerMarks'
// 「我的持仓与收益」：顶部一排关键数字（市值、收益、对比 QQQ / SPY、现金占比、持仓数），走势图，再是一张可排序、可按主题筛选的持仓表。
// 按研究持仓记录的份额从建仓日起买入持有，和同样本金买 QQQ、SPY 比。只读计划文档。
import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BENCHMARKS, buildHoldingRows, computeTracking, trackInputs } from '../tracking'
import type { PlanDocument } from '../types'
import { TrackingChart, type ChartLine } from './TrackingChart'
import { usePriceData } from './usePriceData'
import { TableWrap } from '../../../components/ui'

const pct = (v: number | null | undefined, digits = 1): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(digits)}%`
const share = (v: number | null | undefined, digits = 1): string => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)
const pts = (v: number): string => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(2)}`
const usd = (v: number, digits = 0): string =>
  `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const signedUsd = (v: number): string => (Math.abs(v) < 0.5 ? '$0' : `${v > 0 ? '+' : ''}${usd(v)}`)
const tone = (v: number | null | undefined): string | undefined => (v === null || v === undefined || Math.abs(v) < 1e-9 ? undefined : v > 0 ? 'is-up' : 'is-down')

type SortKey = 'label' | 'tier' | 'theme' | 'shares' | 'costPrice' | 'price' | 'value' | 'weight' | 'daily' | 'cumulative' | 'ret' | 'contrib'
const COLUMNS: { key: SortKey; label: string; full: string; num: boolean }[] = [
  { key: 'label', label: '持仓', full: '持仓', num: false },
  { key: 'tier', label: '档位', full: '档位（目标占比）', num: false },
  { key: 'theme', label: '主题', full: '主题', num: false },
  { key: 'shares', label: '股数', full: '股数', num: true },
  { key: 'costPrice', label: '成本价', full: '成本价', num: true },
  { key: 'price', label: '现价', full: '现价', num: true },
  { key: 'value', label: '市值', full: '市值', num: true },
  { key: 'weight', label: '占比', full: '占比', num: true },
  { key: 'daily', label: '今日盈亏', full: '今日盈亏（按金额排序）', num: true },
  { key: 'cumulative', label: '累计盈亏', full: '累计盈亏（按金额排序）', num: true },
  { key: 'ret', label: '收益', full: '收益', num: true },
  { key: 'contrib', label: '贡献', full: '贡献（百分点）', num: true },
]
/** 仓位档位（作者持仓才有）：行 id → 第几档、档名、目标占比（%） */
export type TierInfo = { tier: number; label: string; target: number; slot?: string }
/** 实际占比离目标超过这么多个百分点就提示 */
const DRIFT_ALERT_PTS = 1.5
const SERIES_LABEL: Record<string, string> = { portfolio: '我的组合', QQQ: 'QQQ', SPY: 'SPY' }

function sortValue(r: ProfitRow, key: SortKey, tiers?: Record<string, TierInfo>): number | string | null {
  switch (key) {
    case 'daily':
    case 'cumulative':
      return r[key]?.amount ?? null
    case 'tier':
      return tiers?.[r.id] ? tiers[r.id].tier : null
    case 'label':
      return r.code ?? r.name
    case 'theme':
      return r.themes[0] ?? null
    case 'shares':
      return r.sharesText === null ? null : Number(r.sharesText)
    default:
      return r[key]
  }
}

function compareRows(a: ProfitRow, b: ProfitRow, key: SortKey, dir: 1 | -1, tiers?: Record<string, TierInfo>): number {
  const x = sortValue(a, key, tiers)
  const y = sortValue(b, key, tiers)
  // 空值总在最后
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
  if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y), 'zh') * dir
  // 同档按市值从大到小
  if (key === 'tier' && x === y) return (b.value ?? 0) - (a.value ?? 0)
  return (x - y) * dir
}

function ProfitValue({ profit }: { profit: Profit | null }) {
  if (!profit) return <>—</>
  return <>{profit.amount > 0 ? '+' : ''}{usd(profit.amount, 2)} <em>{pct(profit.rate, 2)}</em></>
}

function ProfitCells({ daily, cumulative }: Pick<ProfitRow, 'daily' | 'cumulative'>) {
  return (
    <>
      <td className={`ip-num ip-profit ${tone(daily?.amount) ?? ''}`} data-label="今日盈亏"><span><ProfitValue profit={daily} /></span></td>
      <td className={`ip-num ip-profit ${tone(cumulative?.amount) ?? ''}`} data-label="累计盈亏"><span><ProfitValue profit={cumulative} /></span></td>
    </>
  )
}

function ProfitSummary({ holdings, marks, value }: { holdings: ProfitRow[]; marks: OwnerMarks; value: number }) {
  const daily = sumProfit(holdings, 'daily')
  const cumulative = sumProfit(holdings, 'cumulative')
  return (
    <div className="ip-kpis ip-profit-summary" role="group" aria-label="持仓盈亏">
      <div className="ip-kpi ip-kpi--lead">
        <span>当前市值</span>
        <strong>{usd(value, 2)}</strong>
        <small>{marks.label}</small>
      </div>
      <div className="ip-kpi ip-kpi--lead">
        <span>今日盈亏</span>
        <strong className={tone(daily?.amount)}><ProfitValue profit={daily} /></strong>
        <small>{!marks.hasMark ? '等待建仓后首次报价' : !daily ? '缺少昨收价' : marks.asOf.slice(0, 10) + (marks.entryDay ? ' · 从建仓起算' : ' · 较上一交易日收盘')}</small>
      </div>
      <div className="ip-kpi ip-kpi--lead" data-testid="ip-track-summary">
        <span>累计盈亏</span>
        <strong className={tone(cumulative?.amount)}><ProfitValue profit={cumulative} /></strong>
        <small>自 {marks.start} 建仓以来</small>
      </div>
    </div>
  )
}

export function ModelTrackingView({
  children,
  doc,
  marks,
  active = true,
  themeFilter,
  onThemeFilter,
  tiers: tiersProp,
  pendingSlot,
  linkFor,
}: {
  children?: React.ReactNode
  doc: PlanDocument
  marks?: OwnerMarks
  active?: boolean
  /** 受控的主题筛选（null = 全部）；不传则组件自己管 */
  themeFilter?: string | null
  onThemeFilter?: (theme: string | null) => void
  /** 仓位档位（作者持仓）：给了就多一列「档位」、一排档位概览，默认按档位排序 */
  tiers?: Record<string, TierInfo>
  /** 待选仓位仅在对应档位做备注，现金仍在原行。 */
  pendingSlot?: Pick<TierInfo, 'tier' | 'label' | 'target'> & { budgetUsd?: number }
  /** 持仓行 → 站内公司页（代码 → 链接）；给了就把代码和名称做成链接 */
  linkFor?: (code: string) => { href: string; title: string } | null
}): JSX.Element {
  // 空的档位表当作没有档位
  const tiers = tiersProp && Object.keys(tiersProp).length > 0 ? tiersProp : undefined
  const inputs = useMemo(() => trackInputs(doc.research), [doc.research])
  const symbols = useMemo(
    () => (inputs.positions.length ? [...inputs.positions.map(p => p.symbol).filter((s): s is string => !!s), ...BENCHMARKS] : []),
    [inputs.positions],
  )
  const prices = usePriceData(symbols, active && !marks)
  const [startInput, setStartInput] = useState('')
  const [mode, setMode] = useState<'usd' | 'index'>('index')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(tiers ? { key: 'tier', dir: 1 } : { key: 'value', dir: -1 })
  const [ownFilter, setOwnFilter] = useState<string | null>(null)
  const [tierFilter, setTierFilter] = useState<number | null>(null)
  const filter = themeFilter !== undefined ? themeFilter : ownFilter
  const setThemeOnly = onThemeFilter ?? setOwnFilter
  // 主题筛选和档位筛选二选一：选了一个就清掉另一个
  const setFilter = (t: string | null): void => {
    setThemeOnly(t)
    if (t !== null) setTierFilter(null)
  }
  const pickTier = (t: number | null): void => {
    setTierFilter(t)
    if (t !== null) setThemeOnly(null)
  }
  const columns = COLUMNS.filter(c => {
    if (c.key === 'tier') return !!tiers
    if (c.key === 'daily' || c.key === 'cumulative') return !!marks
    return c.key !== 'ret' || !marks
  })

  const result = useMemo(
    () => (marks || prices.status === 'done' ? computeTracking({ positions: inputs.positions, cashUsd: inputs.cashUsd, book: marks?.book ?? prices.book, opening: marks?.opening, start: startInput || null }) : null),
    [marks, prices.status, prices.book, inputs, startInput],
  )
  const holdings = useMemo(() => buildHoldingRows(doc.research, result).map(r => withProfit(r, marks)), [doc.research, result, marks])

  const method = (
    <details className="ip-note">
      <summary>说明</summary>
      {marks ? <p>按模拟建仓的整股数跟踪，市值等于股数乘以报价。QQQ 和 SPY 按同期报价投入相同本金。今日盈亏按报价所属的美东交易日计算，建仓当天从建仓价算起，此后与上一交易日收盘价比较。累计盈亏始终按建仓成本计算。组合收益率的分母包含现金。图表起点只影响区间收益、基准对比和贡献。盈亏不含分红、税费和交易成本。</p> : <>
      <p>
        这是按记录份额算的模型组合（纸面组合）：从建仓日起一直持有，不加减仓；价格用本站复权收盘价，分红按再投资算，不算交易费用和税。
        QQQ、SPY 用同一天、同样本金（起点组合市值，含记录的现金）买入作对比。
      </p>
      <p>
        市值 = 股数 × 最新收盘价；占比 = 占本表合计市值；收益按复权价算（含分红），所以和「现价 ÷ 成本价」可能差一点；贡献 = 这条持仓的盈亏 ÷ 起点本金（百分点），各条相加等于组合收益。
        涨跌颜色沿用本页：涨红跌绿。
      </p></>}
    </details>
  )

  if (!inputs.positions.length) {
    return (
      <section className="ip-track" aria-labelledby="ip-track-title">
        <h3 id="ip-track-title" className="ip-h3">收益：对比 QQQ / SPY</h3>
        <p className="ip-muted" role="status">
          还没有记了份额的研究持仓。批量粘贴清单时给每行写上比例（如 <code>| 15%</code>）并填总资金，会按收盘价算好股数；也可以在每条的原币明细里填份额。
        </p>
        {method}
      </section>
    )
  }

  const ok = result?.state === 'ok' ? result : null
  const s = ok?.summary ?? null
  const recordedTotal = holdings.reduce((a, r) => a + (r.value0 ?? r.value ?? 0), 0)
  const capital = ok ? ok.capital : recordedTotal
  const navEnd = ok ? ok.nav[ok.nav.length - 1] : recordedTotal
  const gain = s ? navEnd - capital : 0
  const totalReturn = s ? s.portfolio.totalReturn : 0
  const cashValue = holdings.filter(r => r.cash).reduce((a, r) => a + (r.value ?? 0), 0)
  const availableCash = cashValue - (pendingSlot?.budgetUsd ?? 0)
  const tableTotal = holdings.reduce((a, r) => a + (r.value ?? 0), 0)
  const positionCount = holdings.filter(r => !r.cash).length
  const waiting = !s

  const excludedNote =
    result && result.state !== 'no-benchmark' && result.excluded.length > 0 ? (
      <p className="ip-muted" data-testid="ip-track-excluded">
        暂无价格、未计入收益：
        {result.excluded.map(e => `${e.label}${e.reason === 'no-start-price' ? '（起点那天还没有价格）' : ''}`).join('、')}。
        本站只有部分美股、ETF 和比特币的日线。
      </p>
    ) : null
  const noSharesNote = inputs.noShares.length ? <p className="ip-muted">没记份额、未计入收益：{inputs.noShares.join('、')}。</p> : null

  // 图表区：载入中 / 算不了 / 等下一个收盘 / 走势
  let chartArea: React.ReactNode
  if (!result) {
    chartArea = (
      <p className="ip-muted" role="status">
        {prices.status === 'error' ? '价格清单没有载入，稍后再试；下面先按建仓时的金额显示。' : '正在载入收盘价…'}
      </p>
    )
  } else if (!ok) {
    chartArea = (
      <>
        {(result.state === 'no-start' || result.state === 'no-dates') && (
          <label className="ip-field">
            <span>起点</span>
            <input type="date" value={startInput} onChange={e => setStartInput(e.target.value)} />
          </label>
        )}
        <p className="ip-warn" role="status">
          {result.state === 'no-start'
            ? '这些持仓还没有估值日（没折算人民币市值），不知道从哪天算起：请选一个起点。'
            : result.state === 'no-benchmark'
              ? `基准价格没有载入（${result.missing.join('、')}），暂时比不了。`
              : result.state === 'no-dates'
                ? `${result.start} 之后还没有共同的收盘价。下一个美股交易日收盘、价格更新后开始跟踪。`
                : '记了份额的持仓都没有本站价格，暂时算不了。'}
        </p>
      </>
    )
  } else if (!s) {
    chartArea = (
      <p className="ip-muted ip-track-wait" role="status" data-testid="ip-track-waiting">
        {marks ? '等待下一批完整报价后显示收益走势。' : <>{startInput ? `${ok.start} 之后还没有新的收盘价。` : `建仓日 ${ok.start} 之后还没有新的收盘价。`}下一个美股交易日收盘、价格更新后开始跟踪并画走势；上面先显示建仓时的数字。</>}
      </p>
    )
  } else {
    const lines: ChartLine[] = [
      { key: 'portfolio', label: SERIES_LABEL.portfolio, values: ok.nav },
      ...BENCHMARKS.map(b => ({ key: b, label: SERIES_LABEL[b], values: ok.bench[b] })),
    ].map(l => (mode === 'index' ? { ...l, values: l.values.map(v => (v / ok.capital) * 100) } : l))
    chartArea = (
      <>
        <TrackingChart
          dates={ok.dates}
          dateLabel={marks ? i => i === 0 && ok.start === ok.defaultStart ? ok.start + ' 建仓'
            : i === ok.dates.length - 1 ? marks.asOf : ok.dates[i] + ' 收盘' : undefined}
          lines={lines}
          tickFormat={v => (mode === 'index' ? v.toFixed(marks && ok.start === ok.end ? 2 : 0) : v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v.toFixed(0)}`)}
          format={(v, l) => {
            const base = l.values[0]
            return `${mode === 'index' ? v.toFixed(1) : usd(v)}（${pct(base > 0 ? v / base - 1 : 0)}）`
          }}
          label={`组合与 QQQ、SPY 的${mode === 'index' ? '起点 = 100 指数' : '美元市值'}走势：${ok.start} 至 ${ok.end}，共 ${new Set(ok.dates).size} 个交易日。组合 ${pct(s.portfolio.totalReturn, 2)}，QQQ ${pct(s.bench.QQQ.totalReturn, 2)}，SPY ${pct(s.bench.SPY.totalReturn, 2)}。`}
        />
        <ul className="ip-track-legend" aria-hidden="true">
          {lines.map(l => (
            <li key={l.key} data-series={l.key}>
              {l.label}
            </li>
          ))}
        </ul>
      </>
    )
  }

  // 主题筛选：按主题市值从大到小，现金放最后
  const themeTotals = new Map<string, { value: number; count: number; cash: boolean }>()
  for (const r of holdings)
    for (const t of r.themes) {
      const g = themeTotals.get(t) ?? { value: 0, count: 0, cash: r.cash }
      g.value += r.value ?? 0
      g.count++
      themeTotals.set(t, g)
    }
  const themeList = [...themeTotals.entries()].sort((a, b) => Number(a[1].cash) - Number(b[1].cash) || b[1].value - a[1].value)
  const activeFilter = filter && themeTotals.has(filter) ? filter : null
  // 档位概览：按档汇总目标与实际占比
  const tierGroups = tiers
    ? (() => {
        const m = new Map<number, { tier: number; label: string; rows: { code: string; slot: string }[]; target: number; weight: number }>()
        for (const r of holdings) {
          const t = tiers[r.id]
          if (!t) continue
          const g = m.get(t.tier) ?? { tier: t.tier, label: t.label, rows: [], target: 0, weight: 0 }
          g.rows.push({ code: r.code ?? r.name, slot: t.slot ?? r.id })
          g.target += t.target
          g.weight += (r.weight ?? 0) * 100
          m.set(t.tier, g)
        }
        return [...m.values()].sort((a, b) => a.tier - b.tier)
      })()
    : []
  // 外面（主题表、环形图）选了主题时档位筛选自动让位
  const activeTier = !activeFilter && tierFilter !== null && tierGroups.some(g => g.tier === tierFilter) ? tierFilter : null
  const activeTierLabel = activeTier !== null ? tierGroups.find(g => g.tier === activeTier)?.label ?? null : null
  const filterName = activeFilter ?? activeTierLabel
  const visible = activeFilter
    ? holdings.filter(r => r.themes.includes(activeFilter))
    : activeTier !== null
      ? holdings.filter(r => tiers?.[r.id]?.tier === activeTier)
      : holdings
  const sorted = [...visible.filter(r => !r.cash).sort((a, b) => compareRows(a, b, sort.key, sort.dir, tiers)), ...visible.filter(r => r.cash)]
  const toggleSort = (key: SortKey): void =>
    setSort(cur => (cur.key === key ? { key, dir: cur.dir === 1 ? -1 : 1 } : { key, dir: key === 'label' || key === 'theme' || key === 'tier' ? 1 : -1 }))
  const sub = filterName
    ? (() => {
        const v1 = visible.reduce((a, r) => a + (r.value ?? 0), 0)
        const tracked = visible.filter(r => r.value0 !== null && r.value !== null && r.ret !== null)
        const v0 = tracked.reduce((a, r) => a + (r.value0 ?? 0), 0)
        const t1 = tracked.reduce((a, r) => a + (r.value ?? 0), 0)
        return {
          value: v1,
          daily: sumProfit(visible, 'daily'),
          cumulative: sumProfit(visible, 'cumulative'),
          weight: tableTotal > 0 ? v1 / tableTotal : null,
          ret: v0 > 0 ? t1 / v0 - 1 : null,
          contrib: visible.some(r => r.contrib !== null) ? visible.reduce((a, r) => a + (r.contrib ?? 0), 0) : null,
        }
      })()
    : null

  return (
    <section className="ip-track" aria-labelledby="ip-track-title">
      <h3 id="ip-track-title" className="ip-sr-only">收益：对比 QQQ / SPY</h3>
      {marks && <ProfitSummary holdings={holdings} marks={marks} value={navEnd} />}
      {children}
      <div className="ip-kpis" data-testid="ip-kpis" data-waiting={waiting ? 'true' : undefined}>
        {!marks && <div className="ip-kpi ip-kpi--lead">
          <span>当前市值</span>
          <strong>{usd(navEnd)}</strong>
          <small>本金 {usd(capital)}</small>
        </div>}
        {(!marks || startInput) && <div className="ip-kpi ip-kpi--lead" data-testid={marks ? 'ip-period-summary' : 'ip-track-summary'}>
          <span>{marks ? '区间盈亏' : '累计收益'}</span>
          <strong className={tone(totalReturn)}>
            {marks ? (gain > 0 ? '+' : '') + usd(gain, 2) : signedUsd(gain)} <em>{pct(totalReturn, 2)}</em>
          </strong>
          <small>
            {s
              ? `${s.portfolio.annualized !== null ? `年化 ${pct(s.portfolio.annualized)}` : '满一年后显示年化'} · 最大回撤 ${pct(s.portfolio.drawdown.depth)}`
              : marks ? '等待下一批报价' : '下一个收盘后开始计算'}
          </small>
        </div>}
        {marks && !startInput && <div className="ip-kpi">
          <span>最大回撤</span>
          <strong>{s ? pct(s.portfolio.drawdown.depth, 2) : '—'}</strong>
          <small>{s?.portfolio.annualized != null ? `年化 ${pct(s.portfolio.annualized)}` : '满一年后显示年化'}</small>
        </div>}
        {BENCHMARKS.map(b => {
          const ex = s ? s.portfolio.totalReturn - s.bench[b].totalReturn : null
          return (
            <div className="ip-kpi" key={b}>
              <span>对比 {b}</span>
              <strong className={tone(ex)}>{ex === null ? '—' : `${pts(ex)} 个百分点`}</strong>
              <small>{s ? `${b} ${pct(s.bench[b].totalReturn, 2)}，回撤 ${pct(s.bench[b].drawdown.depth)}` : '同一天、同样本金买入'}</small>
            </div>
          )
        })}
        <div className="ip-kpi">
          <span>{marks ? '可用现金占当前市值' : pendingSlot?.budgetUsd ? '可用现金占比' : '现金占比'}</span>
          <strong>{share(navEnd > 0 ? availableCash / navEnd : null, pendingSlot?.budgetUsd ? 2 : 1)}</strong>
          <small>{usd(availableCash, marks ? 2 : 0)}{pendingSlot?.budgetUsd ? ` · 已扣除${pendingSlot.label}预留` : ''}</small>
        </div>
        <div className="ip-kpi">
          <span>{tiers ? '证券数' : '持仓数'}</span>
          <strong>{positionCount} 只</strong>
          <small>{themeList.filter(([, g]) => !g.cash).length} 个主题{cashValue > 0 ? ' + 现金' : ''}</small>
        </div>
      </div>
      <p className="ip-muted ip-track-meta">
        {ok ? (
          <>
            起点 {ok.start}（{startInput ? '你选的日期' : '建仓日'}{startInput && ok.start !== startInput ? '，顺延到下一个交易日' : ''}）· 截至 {marks?.asOf ?? ok.end}{marks && marks.asOf.length > 10 && ' 美东时间'} · 本金{' '}
            {usd(ok.capital, 2)}
            {ok.cashUsd > 0 ? `（含现金 ${usd(ok.cashUsd, 2)}）` : ''}。
            {ok.cappedBy ? ` 有持仓的价格只更新到 ${ok.cappedBy}，整体截至这天。` : ''}
            {startInput && (marks ? ' 切换区间不影响今日盈亏和建仓以来的累计盈亏。' : ' 换了起点就是假设同样的份额从那天起持有，和实际建仓不同。')}
          </>
        ) : (
          `按建仓时记录的金额：本金 ${usd(recordedTotal, 2)}。`
        )}
      </p>

      {/* 建仓后还没有新收盘时起点只能是建仓日，选择器没用，先不显示；自己选过起点的仍保留「回到建仓日」 */}
      {ok && (s || startInput) && (
        <div className="ip-track-controls">
          <label className="ip-field ip-field--inline">
            <span>起点</span>
            <input
              type="date"
              value={startInput || ok.defaultStart || ok.start}
              min={marks ? ok.defaultStart ?? undefined : undefined}
              max={ok.end}
              onChange={e => {
                if (marks && !e.target.validity.valid) return
                setStartInput(e.target.value === ok.defaultStart ? '' : e.target.value)
              }}
            />
          </label>
          {startInput && (
            <button type="button" className="tool-btn ip-btn" onClick={() => setStartInput('')}>
              回到建仓日
            </button>
          )}
          {s && (
          <div className="ip-seg" role="group" aria-label="纵轴">
            <button type="button" aria-pressed={mode === 'index'} onClick={() => setMode('index')}>
              起点 = 100
            </button>
            <button type="button" aria-pressed={mode === 'usd'} onClick={() => setMode('usd')}>
              美元市值
            </button>
          </div>
          )}
        </div>
      )}
      {chartArea}

      {tierGroups.length > 0 && (
        <div className="ip-tiers" role="group" aria-label="按仓位档位筛选持仓" data-testid="ip-tiers">
          {tierGroups.map(g => {
            const drift = g.weight - g.target
            const slots = new Set(g.rows.map(r => r.slot)).size
            return (
              <button
                key={g.tier}
                type="button"
                className="ip-tier-card"
                data-tier={g.tier}
                aria-pressed={activeTier === g.tier}
                onClick={() => pickTier(activeTier === g.tier ? null : g.tier)}
              >
                <span className="ip-tier-card__head">
                  <strong>{g.label}</strong>
                  <span className="ip-tier-card__target">{slots} 仓 · {g.rows.length} 只证券</span>
                </span>
                <span className="ip-tier-card__codes">{g.rows.map(r => r.code).join(' · ')}</span>
                {/* 进度条满格为 30% */}
                <svg className="ip-tier-card__bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                  <rect className="ip-tier-card__track" width="100" height="4" rx="2" />
                  <rect className="ip-tier-card__fill" width={Math.min(100, (g.weight / 30) * 100)} height="4" rx="2" />
                </svg>
                <span className="ip-tier-card__sum">
                  合计 <b>{g.weight.toFixed(1)}%</b>
                  <span className={Math.abs(drift) >= DRIFT_ALERT_PTS ? 'is-drift' : undefined}>
                    {' '}
                    目标 {Number(g.target.toFixed(2))}%{Math.abs(drift) >= 0.5 ? `（${drift > 0 ? '+' : '−'}${Math.abs(drift).toFixed(1)}）` : ''}
                  </span>
                </span>
                {pendingSlot?.tier === g.tier && (
                  <span className="ip-tier-card__sum">{pendingSlot.label}待选 · 预留 {pendingSlot.target}%</span>
                )}
              </button>
            )
          })}
        </div>
      )}

      <div className="ip-filter" id="ip-holdings-filter" tabIndex={-1} role="group" aria-label="按主题筛选持仓">
        <span className="ip-filter__label" aria-hidden="true">
          主题
        </span>
        <button
          type="button"
          className="ip-chip"
          aria-pressed={!activeFilter && activeTier === null}
          onClick={() => {
            setFilter(null)
            pickTier(null)
          }}
        >
          全部 <span className="ip-num">{holdings.length}</span>
        </button>
        {themeList.map(([t, g]) => (
          <button key={t} type="button" className="ip-chip" aria-pressed={activeFilter === t} onClick={() => setFilter(activeFilter === t ? null : t)}>
            {t} <span className="ip-num">{g.count}</span>
          </button>
        ))}
      </div>
      <p className="ip-sr-only" aria-live="polite">
        {filterName ? `只看「${filterName}」：${visible.length} 条` : ''}
      </p>

      <TableWrap label="持仓明细" className="ip-table-wrap">
        <table className="ip-table ip-track-table ip-holdings-table ip-stack-table ip-compact-cards" data-profit={marks ? true : undefined} data-testid="ip-holdings-table">
          <caption>
            持仓明细{filterName ? `：${filterName}` : ''}
            <span className="ip-caption-note">点表头排序</span>
          </caption>
          <thead>
            <tr>
              {columns.map(c => (
                <th key={c.key} scope="col" className={c.num ? 'ip-num' : undefined} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="ip-sort" onClick={() => toggleSort(c.key)} title={c.full !== c.label ? c.full : undefined}>
                    {c.label}
                    <span aria-hidden="true" className="ip-sort__mark">{sort.key === c.key ? (sort.dir === 1 ? '▲' : '▼') : ''}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map(r => (
              <tr key={r.id} className={r.cash ? 'is-cash' : undefined}>
                <th scope="row">
                  <HoldingName code={r.code} name={r.cash ? '现金' : r.name} link={!r.cash && r.code && linkFor ? linkFor(r.code) : null} />
                </th>
                {tiers && (
                  <td data-label="档位" className="ip-holding-tier">
                    {tiers[r.id] ? (
                      <button
                        type="button"
                        className="ip-tier-badge"
                        data-tier={tiers[r.id].tier}
                        aria-pressed={activeTier === tiers[r.id].tier}
                        aria-label={`只看${tiers[r.id].label}`}
                        onClick={() => pickTier(activeTier === tiers[r.id].tier ? null : tiers[r.id].tier)}
                      >
                        {tiers[r.id].label}
                      </button>
                    ) : (
                      <span className="ip-muted">—</span>
                    )}
                  </td>
                )}
                <td data-label="主题" className="ip-holding-theme">
                  {r.themes.map(t => (
                    <button
                      key={t}
                      type="button"
                      className="ip-tag-btn"
                      aria-pressed={activeFilter === t}
                      aria-label={`只看「${t}」`}
                      onClick={() => setFilter(activeFilter === t ? null : t)}
                    >
                      {t}
                    </button>
                  ))}
                </td>
                <td className="ip-num" data-label="股数">{r.sharesText ?? '—'}</td>
                <td className="ip-num" data-label="成本价">{r.costPrice !== null ? usd(r.costPrice, 2) : '—'}</td>
                <td className="ip-num" data-label="现价">{r.price !== null ? usd(r.price, 2) : '—'}</td>
                <td className="ip-num" data-label="市值">{r.value !== null ? usd(r.value, marks ? 2 : 0) : '—'}</td>
                <td className="ip-num" data-label="占比">
                  {share(r.weight)}
                  {tiers?.[r.id] && r.weight !== null ? <TargetNote actual={r.weight * 100} target={tiers[r.id].target} /> : null}
                </td>
                {marks ? <ProfitCells daily={r.daily} cumulative={r.cumulative} /> : <td className={`ip-num ${tone(r.ret) ?? ''}`} data-label="收益">{pct(r.ret, 2)}</td>}
                <td className={`ip-num ${tone(r.contrib) ?? ''}`} data-label="贡献（百分点）">{r.contrib === null ? '—' : pts(r.contrib)}</td>
              </tr>
            ))}
          </tbody>
          {sub && (
            <tfoot>
              <tr>
                <th scope="row">「{filterName}」小计</th>
                {tiers && <td data-label="档位" />}
                <td data-label="主题" className="ip-muted">{visible.length} 条</td>
                <td className="ip-num" data-label="股数" />
                <td className="ip-num" data-label="成本价" />
                <td className="ip-num" data-label="现价" />
                <td className="ip-num" data-label="市值">{usd(sub.value, marks ? 2 : 0)}</td>
                <td className="ip-num" data-label="占比">{share(sub.weight)}</td>
                {marks ? <ProfitCells daily={sub.daily} cumulative={sub.cumulative} /> : <td className={`ip-num ${tone(sub.ret) ?? ''}`} data-label="收益">{pct(sub.ret, 2)}</td>}
                <td className={`ip-num ${tone(sub.contrib) ?? ''}`} data-label="贡献（百分点）">{sub.contrib === null ? '—' : pts(sub.contrib)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </TableWrap>
      {filterName && (
        <p className="ip-actions ip-filter-reset">
          <button
            type="button"
            className="tool-btn ip-btn"
            onClick={() => {
              setFilter(null)
              pickTier(null)
            }}
          >
            显示全部 {holdings.length} 条
          </button>
        </p>
      )}
      {excludedNote}
      {noSharesNote}
      {method}
    </section>
  )
}

/** 占比格下的小字：目标占比；偏离超过 DRIFT_ALERT_PTS 个百分点时标出来（价格涨跌带来的偏离，提示是否需要再平衡） */
function HoldingName({ code, name, link }: { code: string | null; name: string; link: { href: string; title: string } | null }): JSX.Element {
  const body = (
    <>
      {code ? <span className="ip-code">{code}</span> : null}
      <span className="ip-holding-name">{name}</span>
    </>
  )
  return link ? <Link className="ip-holding-link" to={link.href} title={link.title}>{body}</Link> : body
}

function TargetNote({ actual, target }: { actual: number; target: number }): JSX.Element {
  const drift = actual - target
  const alert = Math.abs(drift) >= DRIFT_ALERT_PTS
  return (
    <small className={alert ? 'ip-target is-drift' : 'ip-target'} title={alert ? `偏离目标 ${drift > 0 ? '+' : '−'}${Math.abs(drift).toFixed(1)} 个百分点` : undefined}>
      目标 {target}%{alert ? ` ${drift > 0 ? '↑' : '↓'}${Math.abs(drift).toFixed(1)}` : ''}
    </small>
  )
}
