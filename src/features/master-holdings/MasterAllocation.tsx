import React, { useEffect, useMemo, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { loadDataJson } from '../../utils/dataJson'
import { categoryOf } from './CrossSummary'
import { CONFIDENTIAL_HINT, fmtShares, fmtUsd, fmtWeight, listText, rowAction, sideText } from './MasterCards'
import { hasComparison, normalizeTicker } from './picks'
import type { HoldingRow, MasterEntry } from './types'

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

function sectorFor(row: HoldingRow, index: SectorIndex | null | undefined): string | null {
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

/** 横向条形图：SVG 属性定长度（不用内联样式），窄屏随容器缩放 */
export function BarList({ bars, label }: { bars: Bar[]; label: string }): JSX.Element {
  if (!bars.length) return <p className="mh-empty">没有可显示的数据。</p>
  const max = Math.max(...bars.map(b => b.weight), 0.0001)
  return (
    <ul className="mh-bars" aria-label={label}>
      {bars.map(bar => (
        <li key={bar.label} className={`mh-bars__row${bar.label === UNCLASSIFIED ? ' is-muted' : ''}`}>
          <span className="mh-bars__label">{bar.label}</span>
          <svg className="mh-bars__svg" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
            <rect className="mh-bars__track" x={0} y={0} width={100} height={10} rx={2} />
            <rect className="mh-bars__fill" x={0} y={0} width={Math.max(0.8, (bar.weight / max) * 100)} height={10} rx={2} />
          </svg>
          <span className="mh-bars__value">{fmtWeight(bar.weight)}</span>
        </li>
      ))}
    </ul>
  )
}

type SortKey = 'weight' | 'value' | 'action'

const SORT_LABEL: Record<SortKey, string> = { weight: '占比', value: '市值', action: '本季动作' }

/** 季度动作排序：新进、加仓、减仓、持平、无上季对比，只有期权或可转债的排最后 */
function actionRank(row: HoldingRow): number {
  if (!(row.shares > 0)) return 6
  if (!hasComparison(row)) return 5
  return { new: 0, add: 1, trim: 2, hold: 3 }[row.action]
}

const PAGE_ROWS = 50

function HoldingsTable({ master }: { master: MasterEntry }): JSX.Element {
  const [sort, setSort] = useState<SortKey>('weight')
  const [showAll, setShowAll] = useState(false)
  const rows = useMemo(() => {
    const copy = [...master.holdings]
    if (sort === 'action') copy.sort((a, b) => actionRank(a) - actionRank(b) || b.value - a.value)
    else copy.sort((a, b) => (sort === 'weight' ? b.weight - a.weight : b.value - a.value) || b.value - a.value)
    return copy
  }, [master, sort])
  const visible = showAll ? rows : rows.slice(0, PAGE_ROWS)
  const sortHeader = (key: SortKey, className?: string): JSX.Element => (
    <th scope="col" className={className} aria-sort={sort === key ? (key === 'action' ? 'other' : 'descending') : undefined}>
      <button type="button" className={`mh-sort${sort === key ? ' is-active' : ''}`} onClick={() => setSort(key)}>
        {SORT_LABEL[key]}{sort === key ? ' ↓' : ''}
      </button>
    </th>
  )
  return (
    <>
      <TableWrap label={`${master.name}完整持仓`} className="mh-table-wrap">
        <table className="ui-table mh-table">
          <thead>
            <tr>
              <th scope="col">公司</th>
              {sortHeader('weight', 'mh-num')}
              {sortHeader('value', 'mh-num')}
              <th scope="col" className="mh-num">股数</th>
              {sortHeader('action')}
              <th scope="col" className="mh-num">连续持有</th>
              <th scope="col">期权（名义值）与可转债等</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(row => (
              <tr key={row.key}>
                <th scope="row">
                  <span className="mh-company">
                    <strong>{row.ticker ?? row.issuer}</strong>
                    {row.ticker ? <small>{row.issuer}</small> : <small className="mh-pending">代码待核</small>}
                  </span>
                </th>
                <td className="mh-num">{row.shares > 0 ? fmtWeight(row.weight) : '—'}</td>
                <td className="mh-num">{row.shares > 0 ? fmtUsd(row.value) : '—'}</td>
                <td className="mh-num">{row.shares > 0 ? fmtShares(row.shares) : '—'}</td>
                <td>{rowAction(master, row)}</td>
                <td className="mh-num">{row.quartersHeld > 0 ? `${row.quartersHeld} 季` : '—'}</td>
                <td>{sideText(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length > PAGE_ROWS && (
        <button type="button" className="mh-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? `收起，只看前 ${PAGE_ROWS} 行` : `显示全部 ${rows.length} 行`}
        </button>
      )}
    </>
  )
}

function BlockTitle({ title, period, extra }: { title: string; period: string | null; extra?: string }): JSX.Element {
  return (
    <div className="mh-block__head">
      <h4>{title}</h4>
      <span className="mh-block__meta">持仓真实日 {period ?? '—'}{extra ? ` · ${extra}` : ''}</span>
    </div>
  )
}

/** 一位大师自己的仓位分布：行业、资产类型、集中度、完整持仓与本季变化 */
export default function MasterAllocation({ master, sectors }: { master: MasterEntry; sectors: SectorIndex | null | undefined }): JSX.Element {
  const allocation = useMemo(() => buildAllocation(master, sectors), [master, sectors])
  const { side } = allocation
  const added = master.holdings.filter(row => row.shares > 0 && row.action === 'new')
  const ratio = (value: number): string => allocation.stockTotal > 0 ? `，相当于股票合计的 ${fmtWeight(value / allocation.stockTotal)}` : ''

  if (master.status === 'no-filing' || !master.holdings.length) return <p className="mh-empty">暂无可显示的持仓。</p>

  return (
    <div className="mh-alloc">
      <div className="mh-alloc__grid">
        <section className="mh-block" aria-label={`${master.name}按行业分布`}>
          <BlockTitle
            title="按行业"
            period={master.period}
            extra={`已分类 ${fmtWeight(allocation.sectorCoverage)}（按市值）${sectors === undefined ? ' · 公司库读取中' : sectors === null ? ' · 公司库暂不可用' : ''}`}
          />
          <BarList bars={allocation.sectors} label={`${master.name}行业分布`} />
          <p className="mh-lead">行业优先取站内公司库，其余按 SEC 登记的 SIC 代码归类。ETF 与基金单列，暂无行业数据的持仓归「未分类」。</p>
        </section>
        <section className="mh-block" aria-label={`${master.name}按资产类型分布`}>
          <BlockTitle title="按资产类型" period={master.period} />
          <BarList bars={allocation.assets} label={`${master.name}资产类型分布`} />
          <ul className="mh-side" aria-label="不计入股票 100% 的部分">
            <li>看涨期权（名义值）{side.calls ? `${fmtUsd(side.calls)}${ratio(side.calls)}` : '无'}</li>
            <li>看跌期权（名义值）{side.puts ? `${fmtUsd(side.puts)}${ratio(side.puts)}` : '无'}</li>
            <li>可转债等本金类 {side.prnCount ? `${side.prnCount} 笔，市值 ${fmtUsd(side.principalValue)}（本金 ${fmtUsd(side.principal)}）` : '无'}</li>
          </ul>
          <p className="mh-lead">上面的百分比只按股票市值算到 100%；期权与可转债等单列，不计入。</p>
        </section>
      </div>

      <section className="mh-block" aria-label={`${master.name}集中度`}>
        <BlockTitle title="集中度" period={master.period} />
        <dl className="mh-stats">
          <div><dt>持仓只数</dt><dd>{allocation.count}</dd></div>
          <div><dt>前 5 大</dt><dd>{fmtWeight(allocation.top5)}</dd></div>
          <div><dt>前 10 大</dt><dd>{fmtWeight(allocation.top10)}</dd></div>
          <div><dt>股票合计</dt><dd>{fmtUsd(allocation.stockTotal)}</dd></div>
        </dl>
      </section>

      <section className="mh-block" aria-label={`${master.name}本季变化`}>
        <BlockTitle title="本季新进与清仓" period={master.period} />
        <div className="mh-changes">
          <p><strong>本季新进</strong> {listText(added.map(row => `${row.ticker ?? row.issuer} ${fmtWeight(row.weight)}`))}</p>
          <p><strong>本季清仓</strong> {listText(master.exits.map(exit => `${exit.ticker ?? exit.issuer}（上期 ${fmtWeight(exit.prevWeight)}）`))}</p>
          {master.confidentialOmitted && <p className="mh-warn" role="note">{CONFIDENTIAL_HINT}</p>}
        </div>
      </section>

      <section className="mh-block" aria-label={`${master.name}完整持仓表`}>
        <BlockTitle title="完整持仓" period={master.period} extra={`${master.holdings.length} 家发行人`} />
        <HoldingsTable master={master} />
      </section>
    </div>
  )
}
