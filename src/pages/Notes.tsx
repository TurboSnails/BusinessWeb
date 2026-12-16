import React from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, ChevronDown, FileText } from 'lucide-react'
import { Page } from '../components/ui'
import { PageTabs, PageTitle } from '../components/ui/PageTabs'
import { NOTES, allNoteTags, type NoteMeta } from '../data/notes'
import '../styles/etf-notes.css'

const categories = [
  { id: 'all', label: '全部笔记' },
  { id: 'broad', label: '宽基 ETF' },
  { id: 'sector', label: '行业与主题 ETF' },
  { id: 'industry', label: '行业报告' },
  { id: 'stock', label: '个股笔记' },
  { id: 'plan', label: '交易方案' },
]
function categoryOf({ tags }: NoteMeta) {
  if (tags.includes('投资方案')) return 'plan'
  if (tags.includes('行业研究')) return 'industry'
  if (tags.includes('个股')) return 'stock'
  if (tags.includes('宽基ETF')) return 'broad'
  return 'sector'
}
const ordered = [...NOTES].sort((a, b) => b.date.localeCompare(a.date))
const pageSize = 12

export default function Notes(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const category = categories.find(c => c.id === params.get('kind')) ?? categories[0]
  const query = params.get('q') ?? ''
  const active = params.get('tag')
  const pool = category.id === 'all' ? ordered : ordered.filter(n => categoryOf(n) === category.id)
  const tags = allNoteTags(pool)
  const terms = query.toLowerCase().trim().split(/\s+/)
  const matches = pool.filter(n => {
    if (active && !n.tags.includes(active)) return false
    const text = [n.title, n.slug, n.summary, ...n.tags].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
  const shown = params.get('show') === 'all' ? matches : matches.slice(0, pageSize)
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    next.delete('show')
    if (key === 'kind') next.delete('tag')
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: key === 'q' })
  }
  const primaryTags = tags.slice(0, 8)
  const moreTags = tags.slice(8)
  const tagButton = ({ tag, count }: { tag: string; count: number }): JSX.Element => (
    <button key={tag} type="button" className={`notes-filter${active === tag ? ' is-active' : ''}`} aria-pressed={active === tag} onClick={() => change('tag', tag)}>
      {tag} <span>{count}</span>
    </button>
  )

  return (
    <Page className="notes-page">
      <header className="page-head notes-head">
        <PageTitle>ETF 与行业研究笔记</PageTitle>
        <p>笔记保留撰写时的价格和观点。查最新持仓和行情，请看<Link to="/industry-etf">基金清单</Link>或<Link to="/research-notes">公司研究</Link>。</p>
      </header>
      <PageTabs label="研究笔记分类" value={category.id} onChange={id => change('kind', id)}
        items={categories.map(c => ({ ...c, label: c.label + ' · ' + (c.id === 'all' ? ordered.length : ordered.filter(n => categoryOf(n) === c.id).length) }))} />
      <input className="notes-search" aria-label="搜索笔记" type="search" value={query}
        onChange={e => change('q', e.target.value)} placeholder="搜索名称、代码或关键词" />

      <nav className="notes-filters" aria-label="按标签筛选">
        <div className="notes-tags">
          <button type="button" className={`notes-filter${active ? '' : ' is-active'}`} aria-pressed={!active} onClick={() => change('tag', '')}>全部 <span>{pool.length}</span></button>
          {primaryTags.map(tagButton)}
        </div>
        {moreTags.length > 0 && (
          <details className="notes-more" open={moreTags.some(t => t.tag === active) || undefined}>
            <summary className="summary-plain">更多标签 <span>{moreTags.length}</span><ChevronDown size={14} aria-hidden="true" /></summary>
            <div className="notes-tags">{moreTags.map(tagButton)}</div>
          </details>
        )}
      </nav>

      <section className="notes-results" aria-label="笔记列表">
        <div className="notes-results__head">
          <h2>{active || category.label} <span>{matches.length} 篇</span></h2>
          <span>按日期倒序</span>
        </div>
        <div className="notes-list">
          {shown.map(n => (
            <article className="notes-entry" key={n.slug}>
              <time className="notes-entry__date" dateTime={n.date}>{n.date}</time>
              <div className="notes-entry__body">
                <h3><Link to={`/notes/${n.slug}`}>{n.title}</Link></h3>
                <p className="notes-entry__summary">{n.summary}</p>
                <div className="notes-entry__meta">
                  <span>{n.tags.join(' · ')}</span>
                  {n.report && <span className="notes-entry__report"><FileText size={13} aria-hidden="true" />含完整报告</span>}
                </div>
              </div>
              <ArrowRight className="notes-entry__arrow" size={18} aria-hidden="true" />
            </article>
          ))}
          {shown.length === 0 && (
            <div className="notes-empty">
              <p>没有符合的笔记。</p>
              <button type="button" className="btn-ghost" onClick={() => setParams({})}>查看全部笔记</button>
            </div>
          )}
        </div>
        {shown.length < matches.length && (
          <button className="tool-btn notes-expand" type="button" onClick={() => change('show', 'all')}>显示全部笔记（另有 {matches.length - shown.length} 篇）</button>
        )}
      </section>
    </Page>
  )
}
