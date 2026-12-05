import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ACTION_GLYPH, ACTION_NAME, actionKind, actionTagText, type ActionKind } from './actions'
import { fmtUsd, fmtWeight } from './format'
import { holdingLink, type CompanyRefIndex } from './links'
import { labelFit, mapEntries, mapHeight, squarify, type MapEntry } from './treemap'
import type { HoldingRow, MasterEntry } from './types'
import { useElementWidth } from './useLayout'

const LEGEND: ActionKind[] = ['new', 'add', 'trim', 'hold', 'none']

type TileInfo = {
  key: string
  code: string
  title: string
  detail: string
  kind: ActionKind | 'other'
  href: string | null
  linkText: string | null
  weight: number
}

function tileInfo(entry: MapEntry<HoldingRow>, total: number, refs: CompanyRefIndex | null | undefined): TileInfo {
  const weight = total > 0 ? entry.value / total : 0
  if (entry.kind === 'other') {
    return {
      key: '__other',
      code: `其他 ${entry.rows.length} 家`,
      title: `其他 ${entry.rows.length} 家`,
      detail: `合计占 ${fmtWeight(weight)}，${fmtUsd(entry.value)}；完整名单见下方「全部持仓」`,
      kind: 'other',
      href: null,
      linkText: null,
      weight,
    }
  }
  const { row } = entry
  const link = holdingLink({ ticker: row.ticker, tickers: row.tickers ?? [] }, refs)
  return {
    key: row.key,
    code: row.ticker ?? row.issuer.slice(0, 10),
    title: row.ticker ? `${row.ticker} · ${row.issuer}` : row.issuer,
    detail: `占 ${fmtWeight(weight)}，${fmtUsd(row.value)}，本季${actionTagText(row)}`,
    kind: actionKind(row),
    href: link?.href ?? null,
    linkText: link ? (link.kind === 'research' ? '打开研究页' : '打开个股分析') : null,
    weight,
  }
}

/** 仓位地图：按股票市值画方块，前 25 大单独成块；颜色 + 符号表示本季动作；块可点击进入个股页 */
export default function PositionMap({ master, refs, onOther }: {
  master: MasterEntry
  refs: CompanyRefIndex | null | undefined
  /** 点「其他 N 家」：展开下方完整持仓 */
  onOther?: () => void
}): JSX.Element | null {
  const navigate = useNavigate()
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(960)
  const [active, setActive] = useState<string | null>(null)
  const stocks = useMemo(() => master.holdings.filter(r => r.shares > 0), [master])
  const total = stocks.reduce((s, r) => s + r.value, 0)
  const height = mapHeight(width)
  const tiles = useMemo(() => {
    const entries = mapEntries(stocks, r => r.value, 25)
    return squarify(entries, e => e.value, { x: 0, y: 0, w: width, h: height }).map(t => ({ ...t, info: tileInfo(t.item, total, refs) }))
  }, [stocks, width, height, total, refs])
  const present = new Set(tiles.map(t => t.info.kind))
  const activeTile = tiles.find(t => t.info.key === active)

  if (!stocks.length) return null

  const go = (event: React.MouseEvent | React.KeyboardEvent, href: string): void => {
    if ('button' in event && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return
    event.preventDefault()
    navigate(href)
  }

  return (
    <div className="mh-map">
      <div className="mh-map__canvas" ref={wrapRef}>
        <svg
          className="mh-map__svg"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="group"
          aria-label={`${master.name}仓位地图：方块大小是占股票仓位的比例，颜色是本季动作`}
          onMouseLeave={() => setActive(null)}
        >
          {tiles.map(tile => {
            const { info } = tile
            const glyph = info.kind === 'other' ? '' : ACTION_GLYPH[info.kind]
            // 放不下「符号 + 代码」时退一步只放代码（颜色与悬停说明仍区分动作）
            const withGlyph = glyph ? `${glyph} ${info.code}` : info.code
            const glyphFit = labelFit(tile, withGlyph)
            const text = glyphFit === 'none' && glyph ? info.code : withGlyph
            const fit = glyphFit === 'none' && glyph ? labelFit(tile, info.code) : glyphFit
            const label = `${info.title}，${info.detail}${info.linkText ? `，${info.linkText}` : ''}`
            const body = (
              <>
                <title>{label}</title>
                <rect
                  className={`mh-map__rect mh-act--${info.kind}`}
                  x={tile.x + 1}
                  y={tile.y + 1}
                  width={Math.max(0, tile.w - 2)}
                  height={Math.max(0, tile.h - 2)}
                  rx={4}
                />
                {fit !== 'none' && (
                  <text className="mh-map__code" x={tile.x + 7} y={tile.y + 18}>{text}</text>
                )}
                {fit === 'full' && (
                  <text className="mh-map__weight" x={tile.x + 7} y={tile.y + 34}>{fmtWeight(info.weight)}</text>
                )}
              </>
            )
            const common = {
              className: `mh-map__tile${active === info.key ? ' is-active' : ''}`,
              onMouseEnter: () => setActive(info.key),
              onFocus: () => setActive(info.key),
              onBlur: () => setActive(cur => (cur === info.key ? null : cur)),
            }
            if (info.href) {
              const href = info.href
              return (
                <a key={info.key} href={href} aria-label={label} onClick={e => go(e, href)} {...common}>{body}</a>
              )
            }
            if (info.kind === 'other' && onOther) {
              return (
                <g
                  key={info.key}
                  role="button"
                  tabIndex={0}
                  aria-label={`${label}，按回车展开`}
                  onClick={onOther}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOther() } }}
                  {...common}
                >{body}</g>
              )
            }
            return <g key={info.key} role="img" tabIndex={0} aria-label={label} {...common}>{body}</g>
          })}
        </svg>
      </div>
      <div className="mh-map__side">
        <ul className="mh-legend" aria-label="颜色与符号代表的本季动作">
          {LEGEND.filter(k => present.has(k)).map(k => (
            <li key={k}><span className={`mh-legend__swatch mh-act--${k}`} aria-hidden="true">{ACTION_GLYPH[k]}</span>{ACTION_NAME[k]}</li>
          ))}
          {present.has('other') && <li><span className="mh-legend__swatch mh-act--other" aria-hidden="true" />其余合并</li>}
        </ul>
        <p className="mh-map__info" aria-live="polite">
          {activeTile
            ? <><strong>{activeTile.info.title}</strong><span>{activeTile.info.detail}</span>{activeTile.info.linkText && <span className="mh-map__go">点击{activeTile.info.linkText} →</span>}</>
            : <span>把鼠标移到方块上，或用 Tab 键逐个查看公司名、市值和本季动作；点击进入个股页。</span>}
        </p>
      </div>
    </div>
  )
}
