import { useEffect, useState } from 'react'
import { MID_TERM_THEMES } from '../../../data/midTermThemes'
import { ASSET_LABEL, CATEGORY_LABEL, MARKET_LABEL } from '../labels'
import { filterToSearch, type NewsFilter } from '../filters'
import type { AssetId, CategoryId, MarketId, ThemeId } from '../types'

export function NewsFilters({ filter, onChange, onClear }: {
  filter: NewsFilter
  onChange: (next: Partial<NewsFilter>) => void
  onClear: () => void
}): JSX.Element {
  const [moreOpen, setMoreOpen] = useState(false)
  const [query, setQuery] = useState(filter.q)
  useEffect(() => setQuery(filter.q), [filter.q])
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
  return <section className="fn-filters" aria-label="新闻筛选">
    <div className="fn-filters__row">
      <label className="fn-field"><span>市场</span>
        <select aria-label="市场" value={filter.market} onChange={event => onChange({ market: event.target.value as MarketId | 'all' })}>
          <option value="all">全部市场</option>
          {Object.entries(MARKET_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="fn-field"><span>主类</span>
        <select aria-label="主类" value={filter.category} onChange={event => onChange({ category: event.target.value as CategoryId | 'all' })}>
          <option value="all">全部主类</option>
          {Object.entries(CATEGORY_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="fn-field"><span>题材</span>
        <select aria-label="题材" value={filter.theme} onChange={event => onChange({ theme: event.target.value as ThemeId | 'all' })}>
          <option value="all">全部题材</option>
          {MID_TERM_THEMES.map(theme => <option key={theme.id} value={theme.id}>{theme.title}</option>)}
        </select>
      </label>
      <label className="fn-mine"><input type="checkbox" checked={filter.mine} onChange={event => onChange({ mine: event.target.checked })} />与我相关</label>
      <label className="fn-search"><span className="visually-hidden">搜索公司、代码或关键词</span>
        <input type="search" aria-label="搜索公司、代码或关键词" placeholder="搜索公司、代码或关键词" value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <button type="button" className="fn-more-button" aria-expanded={moreOpen} onClick={() => setMoreOpen(value => !value)}>更多<span aria-hidden="true">{moreOpen ? ' −' : ' ＋'}</span></button>
      {active && <button type="button" className="fn-clear" onClick={clearFilters}>清除筛选</button>}
    </div>
    {moreOpen && <div className="fn-filters__more">
      <label className="fn-field"><span>资产</span>
        <select aria-label="资产" value={filter.asset} onChange={event => onChange({ asset: event.target.value as AssetId | 'all' })}>
          <option value="all">全部资产</option>
          {Object.entries(ASSET_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="fn-field"><span>来源信号</span>
        <select aria-label="来源信号" value={filter.signal} onChange={event => onChange({ signal: event.target.value as NewsFilter['signal'] })}>
          <option value="all">全部来源</option>
          <option value="important">见闻重要</option>
          <option value="hot">见闻热榜</option>
        </select>
      </label>
    </div>}
  </section>
}
