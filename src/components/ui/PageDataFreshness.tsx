import React from 'react'
import type { DatasetFreshness } from '../../utils/datasetEnvelope'

/** 一份数据文件的新鲜度（来自 loadDataset 的 freshness）；freshness 为 null 表示还在读或不知道 */
export interface DatasetFreshnessItem {
  label: string
  freshness: DatasetFreshness | null | undefined
  /** 读取失败时的说明（如「数据文件缺失」）；有它时不显示日期 */
  error?: string | null
}

interface PageDataFreshnessProps {
  checkedAt?: string | null
  dataLabel?: string
  dataDates?: Array<string | null | undefined>
  researchAsOf?: string | null
  note?: string
  /** 按数据集逐项显示数据日；过期标「已过期」，partial 或任一市场过期标「部分数据未更新」 */
  datasets?: DatasetFreshnessItem[]
}

const dateText = (value: string | null | undefined): string | undefined => {
  if (!value) return undefined
  const match = value.match(/^\d{4}-\d{2}-\d{2}/)
  return match?.[0]
}

function DatasetEntry({ item }: { item: DatasetFreshnessItem }): JSX.Element | null {
  const { label, freshness, error } = item
  if (error) return <span className="page-data-freshness__dataset is-stale" data-stale="true"><strong>{label}</strong> {error}</span>
  if (!freshness) return null
  const attention = freshness.stale || freshness.partial
  return (
    <span className={`page-data-freshness__dataset${attention ? ' is-stale' : ''}`} data-stale={attention ? 'true' : 'false'} title={freshness.detail}>
      <strong>{label}</strong> {freshness.asOf ?? '缺数据日期'}
      {freshness.partial
        ? <em className="page-data-freshness__badge">部分数据未更新</em>
        : freshness.stale && <em className="page-data-freshness__badge">已过期</em>}
    </span>
  )
}

export function PageDataFreshness({ checkedAt, dataLabel = '数据日期', dataDates = [], researchAsOf, note, datasets = [] }: PageDataFreshnessProps): JSX.Element | null {
  const checked = dateText(checkedAt)
  const dates = [...new Set(dataDates.map(dateText).filter((date): date is string => !!date))].sort()
  const research = dateText(researchAsOf)
  const shown = datasets.filter(d => d.error || d.freshness)
  if (!checked && !dates.length && !research && !note && !shown.length) return null
  const stale = shown.filter(d => d.error || d.freshness?.stale || d.freshness?.partial)
  return <div className="page-data-freshness" role="note" aria-label="数据更新时间">
    {checked && <span><strong>核验日期</strong> {checked}</span>}
    {!!dates.length && <span><strong>{dataLabel}</strong> {dates.join('、')}</span>}
    {shown.map(item => <DatasetEntry key={item.label} item={item} />)}
    {research && <span><strong>原研究日期</strong> {research}</span>}
    {!!stale.length && <span className="page-data-freshness__note">{stale.map(d => d.error ? `${d.label}：${d.error}` : `${d.label}：${d.freshness?.detail}`).join('；')}</span>}
    {note && <span className="page-data-freshness__note">{note}</span>}
  </div>
}
