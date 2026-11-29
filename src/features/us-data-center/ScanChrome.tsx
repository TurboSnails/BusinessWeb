import React from 'react'
import { Callout } from '../../components/ui'
import { formatNyTime } from './format'
import { STALE_TRADING_DAYS, scanStaleness } from './scanData'

/** 交易日 + 生成时间；落后 1–3 个交易日提示「尚未更新」，超过 3 个交易日显示「数据已过期」 */
export function ScanMeta({ asOf, generatedAt, now }: { asOf: string; generatedAt: string; now?: Date }): JSX.Element {
  const { expected, lag, stale } = scanStaleness(asOf, now)
  return <>
    <p className="usdc-meta">
      交易日：{asOf}（纽约）<span>扫描时间：{formatNyTime(generatedAt)}（纽约时间） · 收盘后更新，不是实时数据</span>
    </p>
    {stale
      ? <Callout tone="warn" className="usdc-filter" title="数据已过期">
        这份扫描停在 {asOf}，比最近一个已收盘的美股交易日 {expected} 落后 {lag} 个交易日（超过 {STALE_TRADING_DAYS} 个交易日即视为过期），下面的榜单只反映当时的情况。
      </Callout>
      : lag > 0 && <p className="usdc-scan-lag" role="status">{expected} 收盘后的扫描尚未落盘，暂时显示 {asOf} 的结果。</p>}
  </>
}

export function ScanFooter({ source }: { source: string }): JSX.Element {
  return <p className="usdc-scan-footer">数据：{source} · 收盘后更新 · 不构成买卖建议</p>
}

export function ScanIssues({ issues }: { issues: string[] }): JSX.Element | null {
  if (!issues.length) return null
  return <details className="usdc-scan-issues"><summary>本次扫描的取数说明（{issues.length} 条）</summary>
    <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
  </details>
}
