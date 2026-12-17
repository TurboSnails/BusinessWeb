import React from 'react'
import { Link } from 'react-router-dom'
import { Callout, LoadError } from '../../components/ui'
import { isStale, lagDays, symbolLink, type LibMarket, type ObservationZone, type SnapshotState } from './daily'
import { formatNyTime } from './format'

/** 观测日 + 快照时间 + 更新节奏 */
export function SnapshotMeta({ dateLabel, asOf, fetchedAt, zone = '纽约' }: { zone?: ObservationZone; dateLabel: string; asOf: string | null; fetchedAt: string }): JSX.Element {
  return <p className="usdc-meta">
    {dateLabel}：{asOf ?? '待核对'}（{zone}）
    <span>快照时间：{formatNyTime(fetchedAt)}（纽约时间） · 每个交易日收盘后自动更新，不是实时数据</span>
  </p>
}

/** 观测日距今超过 4 个自然日时提示可能停更 */
export function StaleNotice({ asOf, now, zone }: { asOf: string | null; now?: Date; zone?: ObservationZone }): JSX.Element | null {
  if (!isStale(asOf, now, undefined, zone)) return null
  const lag = lagDays(asOf, now, zone)
  return <Callout tone="warn" className="usdc-filter">
    {asOf ? `数据停在 ${asOf}，已过去 ${lag} 天，` : '数据缺少日期，'}自动更新可能失败了，下面仍是旧快照，请勿当作最新情况。
  </Callout>
}

/** 部分来源本次没取到、沿用上次数据时的提示 */
export function PartialNotice({ parts }: { parts: { label: string; fetchedAt: string | null }[] }): JSX.Element | null {
  if (!parts.length) return null
  return <Callout tone="warn" className="usdc-filter">
    {parts.map(part => `${part.label}${part.fetchedAt ? `沿用 ${formatNyTime(part.fetchedAt)} 的快照` : '暂无数据'}`).join('；')}——本次自动更新没取到。
  </Callout>
}

export function SnapshotError<T>({ state, onRetry }: { state: Extract<SnapshotState<T>, { status: 'error' }>; onRetry: () => void }): JSX.Element {
  return <LoadError
    reason={state.missing ? '数据文件还没有生成或正在部署，请稍后再来。' : undefined}
    detail={state.error}
    onRetry={onRetry}
  />
}

/** 代码单元格：在站内公司库 → 公司研究页并标「研究页」；否则 → 个股查询 */
export function SymbolLink({ symbol, lib }: { symbol: string; lib: LibMarket | null }): JSX.Element {
  const link = symbolLink(symbol, lib)
  return <span className="usdc-daily-symbol">
    <Link className="usdc-symbol" to={link.to} title={link.inLibrary ? '打开站内公司研究页' : '在个股查询中查看行情'}>{symbol}</Link>
    {link.inLibrary && <span className="usdc-daily-lib">研究页</span>}
  </span>
}

export function SourceFooter({ children }: { children: React.ReactNode }): JSX.Element {
  return <p className="usdc-daily-footer">{children}数据仅供参考，不构成买卖建议。</p>
}
