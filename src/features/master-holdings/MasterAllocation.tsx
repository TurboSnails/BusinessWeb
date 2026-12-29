import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadDataJson } from '../../utils/dataJson'
import { isWide } from '../../hooks/useWide'
import { categoryOf } from './CrossSummary'
import { classifyExits, isDisplayHolding, optionsNotRelisted, prevOptionNotional } from './exits'
import { fmtUsd, fmtWeight } from './format'
import HoldingsTable, { type GroupFilter } from './HoldingsTable'
import { CONFIDENTIAL_HINT } from './MasterCards'
import { changeGroup, UNGROUPED, type GroupOf } from './narrative'
import { hasComparison, normalizeTicker } from './picks'
import PositionMap from './PositionMap'
import type { HoldingRow, MasterEntry } from './types'
import { holdingLink, useCompanyRefIndex, type CompanyRefIndex } from './links'

/** 代码 → 行业（公司库 company-index.json 的 s 字段，us / ndx / adr 三个市场） */
export type SectorIndex = Map<string, string>

type IndexItem = { c?: unknown; m?: unknown; s?: unknown }
const SECTOR_MARKETS = new Set(['us', 'ndx', 'adr'])

export function buildSectorIndex(items: IndexItem[]): SectorIndex {
  const index: SectorIndex = new Map()
  for (const item of items) {
    if (typeof item.c !== 'string' || typeof item.s !== 'string' || !item.s || !SECTOR_MARKETS.has(String(item.m))) continue
    const code = normalizeTicker(item.c)
    if (!index.has(code)) index.set(code, item.s)
  }
  return index
}

/** undefined = 读取中，null = 读取失败（仍可使用持仓自带行业） */
export function useSectorIndex(): SectorIndex | null | undefined {
  const [index, setIndex] = useState<SectorIndex | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    loadDataJson<{ items?: IndexItem[] }>('company-index.json').then(
      data => { if (alive) setIndex(buildSectorIndex(Array.isArray(data.items) ? data.items : [])) },
      () => { if (alive) setIndex(null) },
    )
    return () => { alive = false }
  }, [])
  return index
}

export type AssetType = 'stock' | 'indexEtf' | 'goldEtf' | 'cashEtf' | 'longTreasuryEtf' | 'otherEtf'

export const ASSET_LABEL: Record<AssetType, string> = {
  stock: '个股',
  indexEtf: '指数 ETF',
  goldEtf: '黄金 ETF',
  cashEtf: '短期国债 ETF',
  longTreasuryEtf: '中长期国债 ETF',
  otherEtf: '其他 ETF 与基金',
}

/** 名称明显是 ETF 或基金的（代码不在已知清单里时用） */
const ETF_NAME = /\bETF\b|\bETP\b|ISHARES|SPDR|SELECT SECTOR|PROSHARES|DIREXION|VANECK|\bINDEX FD\b/i

export function assetTypeOf(row: Pick<HoldingRow, 'ticker' | 'issuer'>): AssetType {
  const category = categoryOf(row)
  if (category === 'index') return 'indexEtf'
  if (category === 'gold') return 'goldEtf'
  if (category === 'cash') return 'cashEtf'
  if (category === 'longTreasury') return 'longTreasuryEtf'
  return ETF_NAME.test(row.issuer) ? 'otherEtf' : 'stock'
}

export type Bar = { label: string; value: number; weight: number }

export type Allocation = {
  stockTotal: number
  count: number
  top5: number
  top10: number
  sectors: Bar[]
  /** 已分类（行业命中或属于 ETF）的股票市值占比 */
  sectorCoverage: number
  assets: Bar[]
  /** 不计入股票 100% 的部分：期权名义值与可转债等本金类 */
  side: { calls: number; puts: number; principalValue: number; principal: number; prnCount: number }
}

export const UNCLASSIFIED = '未分类'
export const ETF_SECTOR = 'ETF 与基金（不分行业）'

export function sectorFor(row: HoldingRow, index: SectorIndex | null | undefined): string | null {
  const codes = [row.ticker, ...(row.tickers ?? [])].filter((c): c is string => !!c).map(normalizeTicker)
  for (const code of codes) {
    const sector = index?.get(code)
    if (sector) return sector
  }
  return row.sector ?? null
}

function toBars(values: Map<string, number>, total: number): Bar[] {
  return [...values.entries()]
    .map(([label, value]) => ({ label, value, weight: total > 0 ? value / total : 0 }))
    .sort((a, b) => b.value - a.value)
}

/** 只用这一位的持仓：股票按市值算 100%，期权与可转债等单列 */
export function buildAllocation(master: MasterEntry, index: SectorIndex | null | undefined): Allocation {
  const stocks = master.holdings.filter(row => row.shares > 0)
  const stockTotal = stocks.reduce((sum, row) => sum + row.value, 0)
  const sorted = [...stocks].sort((a, b) => b.value - a.value)
  const share = (rows: HoldingRow[]): number => stockTotal > 0 ? rows.reduce((sum, row) => sum + row.value, 0) / stockTotal : 0

  const sectorValues = new Map<string, number>()
  const assetValues = new Map<string, number>()
  let classified = 0
  for (const row of stocks) {
    const asset = assetTypeOf(row)
    assetValues.set(ASSET_LABEL[asset], (assetValues.get(ASSET_LABEL[asset]) ?? 0) + row.value)
    const sector = asset === 'stock' ? sectorFor(row, index) : ETF_SECTOR
    if (sector) classified += row.value
    const label = sector ?? UNCLASSIFIED
    sectorValues.set(label, (sectorValues.get(label) ?? 0) + row.value)
  }

  const side = { calls: 0, puts: 0, principalValue: 0, principal: 0, prnCount: 0 }
  for (const row of master.holdings) {
    for (const option of row.options) {
      if (option.putCall === 'Call') side.calls += option.value
      else side.puts += option.value
    }
    for (const prn of row.other ?? []) {
      side.principalValue += prn.value
      side.principal += prn.principal
      side.prnCount += 1
    }
  }

  return {
    stockTotal,
    count: stocks.length,
    top5: share(sorted.slice(0, 5)),
    top10: share(sorted.slice(0, 10)),
    sectors: toBars(sectorValues, stockTotal),
    sectorCoverage: stockTotal > 0 ? classified / stockTotal : 0,
    assets: toBars(assetValues, stockTotal),
    side,
  }
}

/** 一行股票在行业分布与资产类型分布里落在哪一条（与 buildAllocation 同一口径） */
export function rowGroup(row: HoldingRow, kind: GroupFilter['kind'], index: SectorIndex | null | undefined): string {
  const asset = assetTypeOf(row)
  if (kind === 'asset') return ASSET_LABEL[asset]
  return asset === 'stock' ? sectorFor(row, index) ?? UNCLASSIFIED : ETF_SECTOR
}

/** 本季变化归组：ETF 按资产类型，个股按行业，金矿、生物科技单列 */
export function narrativeGroupOf(index: SectorIndex | null | undefined): GroupOf {
  return row => {
    const asset = assetTypeOf(row)
    if (asset !== 'stock') return ASSET_LABEL[asset]
    const sector = sectorFor(row, index)
    return changeGroup(row, sector ?? UNGROUPED)
  }
}

/** 横向条形图：SVG 属性定长度（不用内联样式），窄屏随容器缩放；给了 onPick 时每条可点，用来筛选下方持仓 */
export function BarList({ bars, label, selected, onPick }: {
  bars: Bar[]
  label: string
  selected?: string | null
  onPick?: (label: string) => void
}): JSX.Element {
  if (!bars.length) return <p className="mh-empty">没有可显示的数据。</p>
  const max = Math.max(...bars.map(b => b.weight), 0.0001)
  return (
    <ul className={`mh-bars${onPick ? ' mh-bars--pick' : ''}`} aria-label={label}>
      {bars.map(bar => {
        const inner = (
          <>
            <span className="mh-bars__label">{bar.label}</span>
            <svg className="mh-bars__svg" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
              <rect className="mh-bars__track" x={0} y={0} width={100} height={10} rx={2} />
              <rect className="mh-bars__fill" x={0} y={0} width={Math.max(0.8, (bar.weight / max) * 100)} height={10} rx={2} />
            </svg>
            <span className="mh-bars__value">{fmtWeight(bar.weight)}</span>
          </>
        )
        const active = selected === bar.label
        return (
          <li key={bar.label} className={`mh-bars__row${bar.label === UNCLASSIFIED ? ' is-muted' : ''}${active ? ' is-active' : ''}`}>
            {onPick
              ? (
                <button
                  type="button"
                  className="mh-bars__btn"
                  aria-pressed={active}
                  aria-label={`${bar.label} ${fmtWeight(bar.weight)}，${active ? '取消筛选' : '只看这一类持仓'}`}
                  onClick={() => onPick(bar.label)}
                >{inner}</button>
              )
              : inner}
          </li>
        )
      })}
    </ul>
  )
}

function BlockTitle({ title, period, extra }: { title: string; period?: string | null; extra?: string }): JSX.Element {
  const meta = [period !== undefined ? `持仓真实日 ${period ?? '—'}` : null, extra].filter(Boolean).join(' · ')
  return (
    <div className="mh-block__head">
      <h3>{title}</h3>
      {meta && <span className="mh-block__meta">{meta}</span>}
    </div>
  )
}

const CHIP_LIMIT = 12

function TickerChip({ ticker, tickers, issuer, note, refs }: {
  ticker: string | null
  tickers?: string[]
  issuer: string
  note: string
  refs: CompanyRefIndex | null | undefined
}): JSX.Element {
  const link = holdingLink({ ticker, tickers: tickers ?? [] }, refs)
  const text = <><strong>{ticker ?? issuer}</strong><small>{note}</small></>
  return link
    ? <Link to={link.href} className="mh-tchip mh-tchip--link" title={`${issuer} · ${link.title}`}>{text}</Link>
    : <span className="mh-tchip" title={issuer}>{text}</span>
}

function sideLeftNote(row: HoldingRow): string {
  const bits = [
    row.options.some(o => o.putCall === 'Call') ? '看涨' : null,
    row.options.some(o => o.putCall === 'Put') ? '看跌' : null,
    (row.other?.length ?? 0) > 0 ? '可转债等' : null,
  ].filter(Boolean)
  return bits.length ? `仍留${bits.join('·')}` : '仍有其他持仓'
}

/** 这一季动了哪些：新进按行业或主题归组；真正清仓与「清股票仍留期权/可转债」分开；上季期权本季未再列出单说；手机上超过 12 个折叠 */
function Changes({ master, groupOf, refs }: { master: MasterEntry; groupOf: GroupOf; refs: CompanyRefIndex | null | undefined }): JSX.Element {
  const [openNew, setOpenNew] = useState(isWide)
  const [openExit, setOpenExit] = useState(isWide)
  const [openSide, setOpenSide] = useState(isWide)
  const [openOpt, setOpenOpt] = useState(isWide)
  const added = useMemo(() => master.holdings.filter(row => row.shares > 0 && hasComparison(row) && row.action === 'new'), [master])
  const { cleared, stockGoneSideLeft } = useMemo(() => classifyExits(master), [master])
  const optionsGone = useMemo(() => optionsNotRelisted(master), [master])
  const groups = useMemo(() => {
    const map = new Map<string, HoldingRow[]>()
    for (const row of [...added].sort((a, b) => b.value - a.value)) {
      const g = groupOf(row)
      map.set(g, [...map.get(g) ?? [], row])
    }
    return [...map.entries()].sort((a, b) =>
      (a[0] === UNGROUPED ? 1 : 0) - (b[0] === UNGROUPED ? 1 : 0)
      || b[1].length - a[1].length
      || b[1].reduce((s, r) => s + r.value, 0) - a[1].reduce((s, r) => s + r.value, 0))
  }, [added, groupOf])

  let budget = openNew ? Infinity : CHIP_LIMIT
  const shownGroups = groups.map(([g, rows]) => {
    const take = Math.max(0, Math.min(rows.length, budget))
    budget -= take
    return { g, rows, shown: rows.slice(0, take) }
  }).filter(x => x.shown.length)
  const shownExits = openExit ? cleared : cleared.slice(0, CHIP_LIMIT)
  const shownSide = openSide ? stockGoneSideLeft : stockGoneSideLeft.slice(0, CHIP_LIMIT)
  const shownOpt = openOpt ? optionsGone : optionsGone.slice(0, CHIP_LIMIT)

  return (
    <div className="mh-changes">
      <div className="mh-changes__col">
        <h4 className="mh-changes__title"><span className="mh-tag mh-act--new"><span aria-hidden="true" className="mh-tag__glyph">★</span>本季新进</span> {added.length} 家</h4>
        {!added.length && <p className="mh-empty">这一季没有新买入。</p>}
        {shownGroups.map(({ g, rows, shown }) => (
          <div key={g} className="mh-changes__group">
            <span className="mh-changes__group-label">{g} · {rows.length} 家</span>
            <span className="mh-tchips">
              {shown.map(row => <TickerChip key={row.key} ticker={row.ticker} tickers={row.tickers} issuer={row.issuer} note={fmtWeight(row.weight)} refs={refs} />)}
            </span>
          </div>
        ))}
        {added.length > CHIP_LIMIT && (
          <button type="button" className="mh-more" aria-expanded={openNew} onClick={() => setOpenNew(v => !v)}>
            {openNew ? '收起' : `再看 ${added.length - CHIP_LIMIT} 家`}
          </button>
        )}
      </div>
      <div className="mh-changes__col">
        <h4 className="mh-changes__title"><span className="mh-tag mh-act--exit"><span aria-hidden="true" className="mh-tag__glyph">✕</span>本季清仓</span> {cleared.length} 家</h4>
        {!cleared.length && !stockGoneSideLeft.length && <p className="mh-empty">上季的持仓一家都没清掉。</p>}
        {!cleared.length && stockGoneSideLeft.length > 0 && <p className="mh-empty">下列公司本季未列股票，但仍有期权或可转债。</p>}
        {cleared.length > 0 && (
          <span className="mh-tchips">
            {shownExits.map(exit => <TickerChip key={exit.key} ticker={exit.ticker} issuer={exit.issuer} note={`上期 ${fmtWeight(exit.prevWeight)}`} refs={refs} />)}
          </span>
        )}
        {cleared.length > CHIP_LIMIT && (
          <button type="button" className="mh-more" aria-expanded={openExit} onClick={() => setOpenExit(v => !v)}>
            {openExit ? '收起' : `再看 ${cleared.length - CHIP_LIMIT} 家`}
          </button>
        )}
        {stockGoneSideLeft.length > 0 && (
          <>
            <h4 className="mh-changes__title">
              <span className="mh-tag mh-act--side"><span aria-hidden="true" className="mh-tag__glyph">◇</span>股票已清，仍有期权或可转债</span> {stockGoneSideLeft.length} 家
            </h4>
            <p className="mh-lead">这些发行人上季有股票、本季股数为 0，但 13F 里还留着期权或可转债，不算整笔清仓。</p>
            <span className="mh-tchips">
              {shownSide.map(exit => (
                <TickerChip
                  key={exit.key}
                  ticker={exit.ticker}
                  issuer={exit.issuer}
                  note={`${sideLeftNote(exit.residual)} · 上期股票 ${fmtWeight(exit.prevWeight)}`}
                  refs={refs}
                />
              ))}
            </span>
            {stockGoneSideLeft.length > CHIP_LIMIT && (
              <button type="button" className="mh-more" aria-expanded={openSide} onClick={() => setOpenSide(v => !v)}>
                {openSide ? '收起' : `再看 ${stockGoneSideLeft.length - CHIP_LIMIT} 家`}
              </button>
            )}
          </>
        )}
        {optionsGone.length > 0 && (
          <>
            <h4 className="mh-changes__title">
              <span className="mh-tag mh-act--side"><span aria-hidden="true" className="mh-tag__glyph">◇</span>上季有期权、本季未再列出</span> {optionsGone.length} 家
            </h4>
            <p className="mh-lead">上季申报的期权在本季公开持仓中没有列出。仅凭两期快照，无法判断是到期、平仓还是其他原因。</p>
            <span className="mh-tchips">
              {shownOpt.map(row => (
                <TickerChip
                  key={row.key}
                  ticker={row.ticker}
                  tickers={row.tickers}
                  issuer={row.issuer}
                  note={`上季期权名义金额 ${fmtUsd(prevOptionNotional(row))}`}
                  refs={refs}
                />
              ))}
            </span>
            {optionsGone.length > CHIP_LIMIT && (
              <button type="button" className="mh-more" aria-expanded={openOpt} onClick={() => setOpenOpt(v => !v)}>
                {openOpt ? '收起' : `再看 ${optionsGone.length - CHIP_LIMIT} 家`}
              </button>
            )}
          </>
        )}
        {master.confidentialOmitted && <p className="mh-warn" role="note">{CONFIDENTIAL_HINT}</p>}
      </div>
    </div>
  )
}

/** 一位大师自己的仓位：仓位地图、行业与资产类型（可点选筛选）、本季新进与清仓、全部持仓 */
export default function MasterAllocation({ master, sectors }: { master: MasterEntry; sectors: SectorIndex | null | undefined }): JSX.Element {
  const allocation = useMemo(() => buildAllocation(master, sectors), [master, sectors])
  const refs = useCompanyRefIndex()
  const [filter, setFilter] = useState<GroupFilter | null>(null)
  const [showAll, setShowAll] = useState(false)
  const tableRef = useRef<HTMLElement | null>(null)
  const { side } = allocation
  const ratio = (value: number): string => allocation.stockTotal > 0 ? `，相当于股票合计的 ${fmtWeight(value / allocation.stockTotal)}` : ''
  const groupOf = useMemo(() => narrativeGroupOf(sectors), [sectors])
  const filterGroup = useCallback((row: HoldingRow, kind: GroupFilter['kind']) => rowGroup(row, kind, sectors), [sectors])
  const displayCount = useMemo(() => master.holdings.filter(isDisplayHolding).length, [master])

  // 换一位大师时清掉筛选与展开
  useEffect(() => { setFilter(null); setShowAll(false) }, [master.slug])

  if (master.status === 'no-filing' || !master.holdings.length) return <p className="mh-empty">暂无可显示的持仓。</p>

  const pick = (kind: GroupFilter['kind']) => (label: string): void => {
    setFilter(cur => (cur && cur.kind === kind && cur.label === label ? null : { kind, label }))
  }
  const scrollToTable = (): void => {
    const el = tableRef.current
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const filterHint = (kind: GroupFilter['kind']): JSX.Element | null => filter && filter.kind === kind
    ? (
      <p className="mh-filter-hint" role="status">
        已筛选下方持仓：{filter.label}
        <button type="button" className="mh-linkbtn" onClick={scrollToTable}>去看 ↓</button>
        <button type="button" className="mh-linkbtn" onClick={() => setFilter(null)}>取消</button>
      </p>
    )
    : null

  return (
    <div className="mh-alloc">
      <section className="mh-block mh-block--map" aria-label={`${master.name}仓位地图`}>
        <BlockTitle title="他最重的几笔" period={master.period} />
        <p className="mh-block__lead">方块越大，占股票仓位越多；颜色和符号表示这一季的动作。</p>
        <dl className="mh-stats" aria-label={`${master.name}集中度`}>
          <div><dt>持仓只数</dt><dd>{allocation.count}</dd></div>
          <div><dt>前 5 大</dt><dd>{fmtWeight(allocation.top5)}</dd></div>
          <div><dt>前 10 大</dt><dd>{fmtWeight(allocation.top10)}</dd></div>
          <div><dt>股票合计</dt><dd>{fmtUsd(allocation.stockTotal)}</dd></div>
        </dl>
        <PositionMap master={master} refs={refs} onOther={() => { setShowAll(true); scrollToTable() }} />
      </section>

      <div className="mh-alloc__grid">
        <section className="mh-block" aria-label={`${master.name}按行业分布`}>
          <BlockTitle
            title="钱放在哪些行业"
            extra={`已分类 ${fmtWeight(allocation.sectorCoverage)}（按市值）${sectors === undefined ? ' · 公司库读取中' : sectors === null ? ' · 公司库暂不可用' : ''}`}
          />
          <BarList bars={allocation.sectors} label={`${master.name}行业分布`} selected={filter?.kind === 'sector' ? filter.label : null} onPick={pick('sector')} />
          {filterHint('sector')}
          <p className="mh-lead">点一条只看这个行业的持仓，再点取消。行业优先取站内公司库，其余按 SEC 登记的 SIC 代码归类。ETF 与基金单列，暂无行业数据的持仓归「未分类」。</p>
        </section>
        <section className="mh-block" aria-label={`${master.name}按资产类型分布`}>
          <BlockTitle title="买的是个股还是 ETF" />
          <BarList bars={allocation.assets} label={`${master.name}资产类型分布`} selected={filter?.kind === 'asset' ? filter.label : null} onPick={pick('asset')} />
          {filterHint('asset')}
          <ul className="mh-side" aria-label="不计入股票 100% 的部分">
            <li>看涨期权（名义值）{side.calls ? `${fmtUsd(side.calls)}${ratio(side.calls)}` : '无'}</li>
            <li>看跌期权（名义值）{side.puts ? `${fmtUsd(side.puts)}${ratio(side.puts)}` : '无'}</li>
            <li>可转债等本金类 {side.prnCount ? `${side.prnCount} 笔，市值 ${fmtUsd(side.principalValue)}（本金 ${fmtUsd(side.principal)}）` : '无'}</li>
          </ul>
          <p className="mh-lead">上面的百分比只按股票市值算到 100%；期权与可转债等单列，不计入。</p>
        </section>
      </div>

      <section className="mh-block" aria-label={`${master.name}本季变化`}>
        <BlockTitle title="这一季动了哪些" period={master.period} />
        <Changes master={master} groupOf={groupOf} refs={refs} />
      </section>

      <section className="mh-block mh-block--table" aria-label={`${master.name}完整持仓表`} ref={tableRef}>
        <BlockTitle title="全部持仓" period={master.period} extra={`${displayCount} 家发行人`} />
        <HoldingsTable
          master={master}
          groupFilter={filter}
          groupOf={filterGroup}
          onClearGroup={() => setFilter(null)}
          showAll={showAll}
          onShowAll={setShowAll}
        />
      </section>
    </div>
  )
}
