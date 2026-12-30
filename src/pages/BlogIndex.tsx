import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlignLeft, ArrowRight, BookOpen, ChevronRight, List, Lock, NotebookPen, PenLine, Search, X } from 'lucide-react'
import { Page } from '../components/ui'
import { LakeHeader } from '../features/sky/LakeHeader'
import { publishedPosts, reportTitle, type BlogEntry } from '../features/blog/catalog'
import { blogCloudApi, useBlogOwner, type BlogCloudApi } from '../features/blog/cloud'
import { useBlogPosts } from '../features/blog/useBlogPosts'
import { glueNumbers } from '../utils/plainWrap'
import OwnerBar from '../features/blog/OwnerBar'
import '../styles/blog.css'
import '../styles/blog-index.css'

function listSummary(post: BlogEntry): string {
  if (!post.tags.includes('周报')) return post.summary
  const sentences = post.summary.match(/[^。！？]+[。！？]?/g) ?? []
  const index = sentences.findIndex(line => line.startsWith('按月调整的那笔钱'))
  if (index < 0) return post.summary
  const [plan] = sentences.splice(index, 1)
  const lead = plan.replace(/，(\d+ 月 \d+ 日中午前后)看结果。/, '。北京时间 $1，再看下个月的结果。')
  return '按本站方案，' + lead + sentences.join('').replace(/，/g, '。')
}

const REPORTS = ['周报', '财报']

function PostRow({ post, owner, compact, blogSearch }: {
  post: BlogEntry
  owner: boolean
  compact: boolean
  blogSearch: string
}): JSX.Element {
  const report = reportTitle(post.title)
  const [year, month, day] = post.publishedAt.split('-')
  const tags = post.tags.filter(tag => tag !== report?.type && tag !== post.category)
  return (
    <article className="blog-row">
      <time className="blog-date" dateTime={post.publishedAt} aria-label={`${year} 年 ${Number(month)} 月 ${day} 日`}>
        <b>{day}</b><span>{Number(month)} 月</span>
        {Number(year) !== new Date().getFullYear() && <small>{year} 年</small>}
      </time>
      <div className="blog-row__main">
        <div className="blog-row__meta">
          <span className="blog-kind">{report?.type ?? post.category}</span>
          {report && <span>{report.period}</span>}
          {post.visibility === 'private' && <span className="blog-private-badge"><Lock size={13} aria-hidden="true" />私密</span>}
        </div>
        <h3>
          <Link to={`/blog/${post.slug}`} state={{ blogSearch }} aria-label={post.title}>
            {report ? report.clauses.map((clause, i) => <span key={i}>{clause}</span>) : post.title}
          </Link>
        </h3>
        {!compact && post.summary && <p>{glueNumbers(listSummary(post))}</p>}
        <div className="blog-row__tags">
          {!compact && report && <span>{post.category}</span>}
          {!compact && tags.map(tag => <span key={tag}>#{tag}</span>)}
          {owner && post.source === 'cloud' && (
            <Link to={`/blog/${post.slug}/edit`} className="blog-card__edit" aria-label={`编辑「${post.title}」`}><PenLine size={14} aria-hidden="true" /> 编辑</Link>
          )}
        </div>
      </div>
      <ChevronRight className="blog-row__go" size={18} aria-hidden="true" />
    </article>
  )
}

export default function BlogIndex({ entries = publishedPosts(), cloudApi = blogCloudApi }: { entries?: BlogEntry[]; cloudApi?: BlogCloudApi }): JSX.Element {
  const [search, setSearch] = useSearchParams()
  const auth = useBlogOwner(cloudApi)
  const navigate = useNavigate()
  // 换新设备时的隐藏入口：1.5 秒内连点 5 下「手记」进入口令页
  const taps = useRef<number[]>([])
  function tapEyebrow() {
    const now = Date.now()
    taps.current = [...taps.current.filter(time => now - time < 1500), now]
    if (taps.current.length >= 5) { taps.current = []; navigate('/blog/write#unlock') }
  }
  const { posts, loading, error: cloudError } = useBlogPosts(entries, cloudApi, auth.token, auth.forget)
  const input = useRef<HTMLInputElement>(null)
  const category = search.get('category') ?? ''
  const tag = search.get('tag') ?? ''
  // 路由会延后渲染。输入立即回显，连续操作基于最近一次选择合并，前进后退时再从链接恢复。
  const latestSearch = useRef(search)
  const [query, setQuery] = useState(search.get('q') ?? '')
  useLayoutEffect(() => {
    latestSearch.current = search
    setQuery(search.get('q') ?? '')
  }, [search])
  const compact = search.get('view') === 'titles'
  const keyword = query.trim().toLocaleLowerCase()
  const categories = [...new Set(posts.map(post => post.category))]
  const reports = REPORTS.filter(type => posts.some(post => post.tags.includes(type)))
  // 只有一个栏目时，「全部文章」和这个栏目的内容相同，优先给出周报和财报。
  const showCategories = categories.length > 1 || !reports.length || !!category
  const latestWeekly = posts.find(post => post.visibility !== 'private' && post.tags.includes('周报'))
  const featured = latestWeekly ?? posts.find(post => post.visibility !== 'private')
  const filtered = posts.filter(post =>
    (!category || post.category === category) && (!tag || post.tags.includes(tag))
    && (!keyword || [post.title, post.summary, post.category, ...post.tags].join(' ').toLocaleLowerCase().includes(keyword))
  )
  const blogSearch = search.toString()

  function update(changes: Partial<Record<'category' | 'tag' | 'q' | 'view', string>>) {
    const next = new URLSearchParams(latestSearch.current)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    latestSearch.current = next
    if (changes.q !== undefined) setQuery(changes.q)
    setSearch(next, { replace: true })
  }

  const filters = (
    <div className="blog-filters">
      <div className="blog-tabs" role="group" aria-label="按栏目筛选">
        <button type="button" aria-pressed={!category && !tag} onClick={() => update({ category: '', tag: '' })}>全部文章</button>
        {reports.map(item => (
          <button key={item} type="button" aria-pressed={tag === item} onClick={() => update({ category: '', tag: item })}>{item}</button>
        ))}
        {showCategories && categories.map(item => (
          <button key={item} type="button" aria-pressed={category === item} onClick={() => update({ category: item, tag: '' })}>{item}</button>
        ))}
      </div>
      <div className="blog-search">
        <Search size={17} aria-hidden="true" />
        <input ref={input} type="search" aria-label="搜索文章" value={query} onChange={e => update({ q: e.target.value })} placeholder="搜索文章或标签" />
        {query && <button type="button" aria-label="清除搜索" onClick={() => { update({ q: '' }); input.current?.focus() }}><X size={16} aria-hidden="true" /></button>}
      </div>
    </div>
  )

  return <Page className="blog-index">
    <LakeHeader
      title="博客"
      subtitle={<><span className="blog-eyebrow-tap" onClick={tapEyebrow}>手记</span> · 投资、AI 与生活</>}
      landmark="library"
      footer={posts.length > 0 ? filters : null}
    >
      {featured && (
        <Link className="ss-btn ss-btn--primary" to={`/blog/${featured.slug}`} state={{ blogSearch }}>
          {latestWeekly ? '读最新周报' : '读最新文章'} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      )}
      <Link className={featured ? 'lake-secondary' : 'ss-btn ss-btn--primary'} to="/first-book">
        <BookOpen size={17} aria-hidden="true" />{featured ? '正念投资' : '读我的书'}
      </Link>
    </LakeHeader>

    {auth.owner ? <OwnerBar onLock={auth.forget} notice={cloudError} />
      : auth.ownerDevice && <div className="blog-owner"><Link to="/blog/write#unlock" className="blog-owner__unlock"><Lock size={14} aria-hidden="true" /> 解锁编辑</Link></div>}

    {posts.length === 0 ? (
      loading ? <p className="blog-loading" role="status">文章加载中…</p> : (
        <section className="blog-panel blog-empty" aria-label="博客文章">
          <h2>{cloudError ? '暂时无法加载在线文章' : '还没有公开文章'}</h2>
          <p>可以先读《正念投资》，或看看其他笔记。</p>
          <div className="ss-hero__acts">
            <Link to="/ai" className="ss-btn ss-btn--ghost">看看 AI 实验室</Link>
            <Link to="/life/one-person-company" className="ss-btn ss-btn--ghost">一人公司笔记</Link>
          </div>
        </section>
      )
    ) : (
      <section className="blog-panel" aria-label="文章列表">
        <div className="blog-results">
          <h2><NotebookPen size={19} aria-hidden="true" />{keyword ? '搜索结果' : '最近发布'}<span aria-live="polite">{filtered.length} 篇</span></h2>
          <div className="blog-view" role="group" aria-label="列表显示方式">
            <button type="button" aria-pressed={!compact} onClick={() => update({ view: '' })}><AlignLeft size={15} aria-hidden="true" />摘要</button>
            <button type="button" aria-pressed={compact} onClick={() => update({ view: 'titles' })}><List size={15} aria-hidden="true" />标题</button>
          </div>
        </div>
        {filtered.length === 0 ? (
          <div className="blog-empty" role="status">
            <h3>没有找到相关文章</h3>
            <p>换个关键词或栏目再看看。</p>
            <button type="button" className="ss-btn ss-btn--ghost" onClick={() => update({ category: '', tag: '', q: '' })}>清空筛选</button>
          </div>
        ) : filtered.map(post => <PostRow key={post.slug} post={post} owner={auth.owner} compact={compact} blogSearch={blogSearch} />)}
      </section>
    )}
  </Page>
}
