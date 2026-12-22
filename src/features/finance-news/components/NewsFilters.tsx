import { useEffect, useState } from 'react'
import { MID_TERM_THEMES } from '../../../data/midTermThemes'
import { ASSET_LABEL, CATEGORY_LABEL, MARKET_LABEL } from '../labels'
import { filterToSearch, type NewsFilter } from '../filters'
import type { AssetId, CategoryId, MarketId, ThemeId } from '../types'

/** 时间线上方的筛选条：搜索在前，三个常用下拉，「更多」里放资产与来源信号。下拉的首项写明「全部××」，不再单列标签。 */
export function NewsFilters({ filter, onChange, onClear }: {
  filter: NewsFilter
  onChange: (next: Partial<NewsFilter>) => void
  onClear: () => void
}): JSX.Element {
  const extraActive = filter.asset !== 'all' || filter.signal !== 'all'
  const [moreOpen, setMoreOpen] = useState(extraActive)
  const [query, setQuery] = useState(filter.q)
  // 地址里的关键词变了才同步到输入框；与输入只差首尾空格时（通常就是刚写进地址的那次）保留原样。
  // 在渲染时比较，不用副作用：副作用在挂载后才执行，会把这之前已输入的内容清空。
  const [syncedQ, setSyncedQ] = useState(filter.q)
  if (filter.q !== syncedQ) {
    setSyncedQ(filter.q)
    if (filter.q !== query.trim()) setQuery(filter.q)
  }
  useEffect(() => {
    if (query.trim() === filter.q) return
    const timer = setTimeout(() => onChange({ q: query }), 300)
    return () => clearTimeout(timer)
  }, [filter.q, onChange, query])
  const clearFilters = (): void => {
    setQuery('')
    onClear()
  }
  const active = Boolean(filterToSearch(filter).toString())
  return <div className="fn-filters" role="search" aria-label="新闻筛选">
    <div className="fn-filters__row">
      <label className="fn-search"><span className="visually-hidden">搜索公司、代码或关键词</span>
        <svg className="fn-search__icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="6" /><path d="m13.5 13.5 4 4" /></svg>
        <input type="search" aria-label="搜索公司、代码或关键词" placeholder="搜索公司、代码或关键词" value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="fn-filters__selects">
        <select className={filter.market !== 'all' ? 'is-set' : undefined} aria-label="市场" value={filter.market} onChange={event => onChange({ market: event.target.value as MarketId | 'all' })}>
          <option value="all">全部市场</option>
          {Object.entries(MARKET_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select className={filter.category !== 'all' ? 'is-set' : undefined} aria-label="主类" value={filter.category} onChange={event => onChange({ category: event.target.value as CategoryId | 'all' })}>
          <option value="all">全部主类</option>
          {Object.entries(CATEGORY_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select className={filter.theme !== 'all' ? 'is-set' : undefined} aria-label="题材" value={filter.theme} onChange={event => onChange({ theme: event.target.value as ThemeId | 'all' })}>
          <option value="all">全部题材</option>
          {MID_TERM_THEMES.map(theme => <option key={theme.id} value={theme.id}>{theme.title}</option>)}
        </select>
      </div>
      <div className="fn-filters__toggles">
        <label className="fn-mine"><input type="checkbox" checked={filter.mine} onChange={event => onChange({ mine: event.target.checked })} />与我相关</label>
        <button type="button" className="fn-more-button" aria-expanded={moreOpen} onClick={() => setMoreOpen(value => !value)}>更多<span aria-hidden="true">{moreOpen ? ' −' : ' ＋'}</span></button>
        {active && <button type="button" className="fn-clear" onClick={clearFilters}>清除筛选</button>}
      </div>
    </div>
    {moreOpen && <div className="fn-filters__more">
      <select className={filter.asset !== 'all' ? 'is-set' : undefined} aria-label="资产" value={filter.asset} onChange={event => onChange({ asset: event.target.value as AssetId | 'all' })}>
        <option value="all">全部资产</option>
        {Object.entries(ASSET_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <select className={filter.signal !== 'all' ? 'is-set' : undefined} aria-label="来源信号" value={filter.signal} onChange={event => onChange({ signal: event.target.value as NewsFilter['signal'] })}>
        <option value="all">全部来源信号</option>
        <option value="important">见闻重要</option>
        <option value="hot">见闻热榜</option>
      </select>
    </div>}
  </div>
}
