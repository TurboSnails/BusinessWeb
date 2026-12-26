import React, { useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, BookOpen, Lock, PenLine, Search } from 'lucide-react'
import { InkHero, Page } from '../components/ui'
import { publishedPosts, type BlogEntry } from '../features/blog/catalog'
import { blogCloudApi, useBlogOwner, type BlogCloudApi } from '../features/blog/cloud'
import { useBlogPosts } from '../features/blog/useBlogPosts'
import { glueNumbers } from '../utils/plainWrap'
import OwnerBar from '../features/blog/OwnerBar'
import '../styles/blog.css'

const CN_MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']

function dayMonth(date: string): { day: string; month: string } {
  const d = new Date(`${date}T00:00:00Z`)
  return { day: String(d.getUTCDate()).padStart(2, '0'), month: CN_MONTHS[d.getUTCMonth()] }
}

function listSummary(post: BlogEntry): string {
  if (!post.tags.includes('周报')) return post.summary
  const sentences = post.summary.match(/[^。！？]+[。！？]?/g) ?? []
  const index = sentences.findIndex(line => line.startsWith('按月调整的那笔钱'))
  if (index < 0) return post.summary
  const [plan] = sentences.splice(index, 1)
  const lead = plan.replace(/，(\d+ 月 \d+ 日中午前后)看结果。/, '。北京时间 $1，再看下个月的结果。')
  return '按本站方案，' + lead + sentences.join('').replace(/，/g, '。')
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
  const categories = [...new Set(posts.map(post => post.category))]
  const category = search.get('category') || ''
  const query = search.get('q') || ''
  const filtered = posts.filter(post => (!category || post.category === category) && (!query || [post.title, post.summary, post.category, ...post.tags].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())))

  function update(key: 'category' | 'q', value: string) {
    const next = new URLSearchParams(search)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearch(next, { replace: true })
  }

  return <Page className="blog-index">
    <InkHero
      variant="sub" artwork="blog"
      className="ss-hero--blog"
      kicker={<p className="ss-hero__date blog-eyebrow-tap" onClick={tapEyebrow}>手记</p>}
      title="这里按日期收录周报和文章。"
      line="想看本周安排，先读最新周报摘要的第一句。"
    />

    {auth.owner ? <OwnerBar onLock={auth.forget} notice={cloudError} />
      : auth.ownerDevice && <div className="blog-owner"><Link to="/blog/write#unlock" className="blog-owner__unlock"><Lock size={14} aria-hidden="true" /> 解锁编辑</Link></div>}

    {posts.length === 0 && loading ? <p className="blog-loading" role="status">文章加载中…</p> : posts.length === 0 ? <section className="ss-card ss-empty" aria-label="博客文章">
      <h2>{cloudError ? '暂时无法加载在线文章' : '还没有公开文章'}</h2>
      <p>可以先读《正念投资》，看看正在做的 AI 项目，或翻一翻我的一人公司笔记。</p>
      <div className="ss-hero__acts"><Link to="/first-book" className="ss-btn ss-btn--primary">读我的书 <ArrowRight size={16} aria-hidden="true" /></Link><Link to="/ai" className="ss-btn ss-btn--ghost">看看 AI 实验室</Link><Link to="/life/one-person-company" className="ss-btn ss-btn--ghost">一人公司笔记</Link></div>
    </section> : <>
      <div className="ss-filter">
        <div role="group" aria-label="按栏目筛选">
          <button type="button" className={!category ? 'ss-chip ss-chip--on' : 'ss-chip'} aria-pressed={!category} onClick={() => update('category', '')}>全部文章</button>
          {categories.map(item => <button key={item} type="button" className={category === item ? 'ss-chip ss-chip--on' : 'ss-chip'} aria-pressed={category === item} onClick={() => update('category', item)}>{item}</button>)}
        </div>
        <label className="ss-search"><Search size={16} aria-hidden="true" /><span className="visually-hidden">搜索文章</span><input type="search" value={query} onChange={event => update('q', event.target.value)} placeholder="搜索文章" /></label>
      </div>

      {filtered.length === 0 ? <div className="ss-card ss-empty" role="status"><h2>没有找到相关文章</h2><p>换个关键词或栏目再看看。</p><button type="button" className="ss-btn ss-btn--ghost" onClick={() => setSearch(new URLSearchParams(), { replace: true })}>清空筛选</button></div> : <section aria-label="文章列表">
        <div className="blog-results-heading"><span>文章 / {String(filtered.length).padStart(2, '0')}</span><span>按发布日期排序</span></div>
        <div className="ss-card">
          {filtered.map((post, index) => {
            const dm = dayMonth(post.publishedAt)
            return <article key={post.slug} className={`ss-post${index === 0 ? ' ss-post--lead' : ''}`}>
              <time className="ss-day" dateTime={post.publishedAt}><b>{dm.day}</b>{dm.month}</time>
              <span>
                <Link to={`/blog/${post.slug}`}><h3>{post.title}</h3></Link>
                <p>{glueNumbers(listSummary(post))}</p>
                <span className="ss-post__meta">
                  <span className="ss-post__cat">{post.category}</span>
                  {post.tags.map(tag => <span key={tag}>#{tag}</span>)}
                  {post.visibility === 'private' && <span className="ss-status"><Lock size={11} aria-hidden="true" /> 私密</span>}
                  {auth.owner && post.source === 'cloud' && <Link to={`/blog/${post.slug}/edit`} className="blog-card__edit" aria-label={`编辑「${post.title}」`}><PenLine size={13} aria-hidden="true" /> 编辑</Link>}
                </span>
              </span>
            </article>
          })}
        </div>
      </section>}
    </>}

    {posts.length > 0 && <Link to="/first-book" className="ss-strip"><BookOpen size={18} aria-hidden="true" /><span className="ss-strip__label">继续阅读</span><b>一套慢下来也能向前的投资方法</b><span className="ss-strip__go">走进《正念投资》 →</span></Link>}
  </Page>
}
