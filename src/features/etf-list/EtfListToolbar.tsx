import React from 'react'
import { Search, X } from 'lucide-react'
import { SORT_LABEL, TREND_LABEL, type EtfFilters, type SortKey, type SortState, type TrendStatus } from './model'

export type SectionOption = { value: string; label: string; count: number; indent?: boolean }

const SORT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '清单默认顺序' },
  { value: 'change:desc', label: '日涨跌：从高到低' },
  { value: 'change:asc', label: '日涨跌：从低到高' },
  { value: 'ret20:desc', label: '近 20 日：从高到低' },
  { value: 'ret20:asc', label: '近 20 日：从低到高' },
  { value: 'name:asc', label: '名称' },
  { value: 'name:desc', label: '名称（倒序）' },
]

const TREND_CHIPS: Array<{ value: 'all' | TrendStatus; label: string; glyph?: string }> = [
  { value: 'all', label: '全部' },
  { value: 'up', label: TREND_LABEL.up, glyph: '↗' },
  { value: 'sideways', label: TREND_LABEL.sideways, glyph: '→' },
  { value: 'down', label: TREND_LABEL.down, glyph: '↘' },
]

export default function EtfListToolbar({ filters, onChange, sort, onSort, sections, trendCounts, shown, total }: {
  filters: EtfFilters
  onChange(next: EtfFilters): void
  sort: SortState
  onSort(next: SortState): void
  sections: SectionOption[]
  trendCounts: Record<'all' | TrendStatus, number>
  shown: number
  total: number
}): JSX.Element {
  const sortValue = sort ? `${sort.key}:${sort.dir}` : ''
  const filtered = filters.q.trim() !== '' || filters.section !== 'all' || filters.trend !== 'all'
  return (
    <div className="etf-toolbar" role="group" aria-label="筛选与排序">
      <div className="etf-toolbar__row">
        <label className="etf-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={filters.q}
            onChange={e => onChange({ ...filters, q: e.target.value })}
            placeholder="搜代码、名称或行业，如 芯片"
            aria-label="搜索 ETF 代码、名称或行业"
          />
          {filters.q && (
            <button type="button" className="etf-search__clear" aria-label="清空搜索" onClick={() => onChange({ ...filters, q: '' })}>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </label>
        <label className="etf-select">
          <span>分类</span>
          <select value={filters.section} onChange={e => onChange({ ...filters, section: e.target.value })}>
            {sections.map(o => (
              <option key={o.value} value={o.value}>{o.indent ? '　' : ''}{o.label}（{o.count}）</option>
            ))}
          </select>
        </label>
        <label className="etf-select">
          <span>排序</span>
          <select
            value={sortValue}
            onChange={e => {
              const [key, dir] = e.target.value.split(':')
              onSort(key ? { key: key as SortKey, dir: dir as 'asc' | 'desc' } : null)
            }}
          >
            {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>
      <div className="etf-toolbar__row">
        <div className="etf-trend-chips" role="group" aria-label="按走势筛选">
          {TREND_CHIPS.map(chip => (
            <button
              key={chip.value}
              type="button"
              className={`ui-chip etf-trend-chip etf-trend-chip--${chip.value}`}
              aria-pressed={filters.trend === chip.value}
              onClick={() => onChange({ ...filters, trend: chip.value })}
            >
              {chip.glyph && <span aria-hidden="true">{chip.glyph}</span>}
              {chip.label}
              <span className="ui-chip__count">{trendCounts[chip.value]}</span>
            </button>
          ))}
        </div>
        <p className="etf-toolbar__count" aria-live="polite">
          {filtered ? `显示 ${shown} / ${total} 只` : `共 ${total} 只`}
          {sort && `，按${SORT_LABEL[sort.key]}${sort.key === 'name' ? (sort.dir === 'desc' ? '倒序' : '') : sort.dir === 'desc' ? '从高到低' : '从低到高'}排（各分组内）`}
          {(filtered || sort) && (
            <button type="button" className="etf-linkbtn" onClick={() => { onChange({ q: '', section: 'all', trend: 'all' }); onSort(null) }}>
              重置
            </button>
          )}
        </p>
      </div>
    </div>
  )
}
