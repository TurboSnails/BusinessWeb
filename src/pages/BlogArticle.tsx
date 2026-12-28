import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Lock, PenLine, Share2 } from 'lucide-react'
import { Page } from '../components/ui'
import NotFound from './NotFound'
import { cloudEntry, findBlogPost, loadBlogMarkdown, publishedPosts, type BlogEntry } from '../features/blog/catalog'
import { renderBlogMarkdown, type BlogHeading } from '../features/blog/markdown'
import { BlogCloudError, blogCloudApi, useBlogOwner, type BlogCloudApi } from '../features/blog/cloud'
import { useBlogPosts } from '../features/blog/useBlogPosts'
import { useArticleSeo } from '../components/RouteSeo'
import '../styles/blog.css'

type Rendered = { html: string; toc: BlogHeading[] }

function dateLabel(date: string): string {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

/** 「周报｜日期区间：主题」这类标题拆成小字的栏目日期和大字的主题，读起来先看到主题。 */
function splitTitle(title: string): { kicker: string; clauses: string[] } {
  const match = title.match(/^(周报|财报)｜([^：]+)：(.+)$/)
  return match ? { kicker: `${match[1]}｜${match[2]}`, clauses: match[3].split(/(?<=，)/) } : { kicker: '', clauses: [] }
}

const nextStep: Record<string, { path: string; label: string; description: string }> = {
  '投资': { path: '/first-book', label: '走进《正念投资》', description: '从文章回到一套完整的投资方法。' },
  'AI': { path: '/ai', label: '探索 AI 实验室', description: '看看这些想法如何做成真实的工具。' },
  '生活': { path: '/life', label: '看看自由之路', description: '继续读关于工作与生活的实践。' },
}

export default function BlogArticle({ entries, markdownLoader = loadBlogMarkdown, cloudApi = blogCloudApi }: { entries?: BlogEntry[]; markdownLoader?: (file: string) => Promise<string>; cloudApi?: BlogCloudApi }): JSX.Element {
  const { slug = '' } = useParams()
  const staticPosts = publishedPosts(entries)
  const staticPost = findBlogPost(slug, staticPosts)
  const auth = useBlogOwner(cloudApi)
  const { posts } = useBlogPosts(staticPosts, cloudApi, auth.token, auth.forget)
  const [cloudPost, setCloudPost] = useState<BlogEntry | null>(null)
  const [missing, setMissing] = useState(false)
  const [body, setBody] = useState<Rendered | null>(null)
  const [error, setError] = useState(false)
  const [shareStatus, setShareStatus] = useState('')
  const post = staticPost || cloudPost
  const baseUrl = import.meta.env.BASE_URL || '/'
  // 在线文章：路由级 SEO 不认识它（默认 noindex），加载后由这里决定；公开才允许收录
  useArticleSeo(cloudPost ? { title: cloudPost.title, description: cloudPost.summary || undefined, path: `/blog/${cloudPost.slug}`, indexable: cloudPost.visibility !== 'private' } : null)

  useEffect(() => {
    let active = true
    setBody(null)
    setError(false)
    setMissing(false)
    setCloudPost(null)
    if (staticPost) {
      markdownLoader(staticPost.file).then(markdown => {
        if (active) setBody(renderBlogMarkdown(markdown, baseUrl, { layout: true }))
      }).catch(() => { if (active) setError(true) })
    } else {
      // 不在构建清单里的链接：到在线文章里找。私密文章只在带口令时返回，访客得到 404。
      cloudApi.read(slug, auth.token || undefined).then(value => {
        if (!active) return
        setCloudPost(cloudEntry(value))
        setBody(renderBlogMarkdown(value.content, baseUrl, { layout: true }))
      }).catch(e => {
        if (!active) return
        if (e instanceof BlogCloudError && e.status === 401) auth.forget()
        else if (e instanceof BlogCloudError && (e.status === 404 || e.status === 400)) setMissing(true)
        else setError(true)
      })
    }
    return () => { active = false }
    // auth.forget 稳定；staticPost 由 slug 决定
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, staticPost?.file, markdownLoader, cloudApi, auth.token])

  if (!staticPost && missing) return <NotFound />
  if (!post) return <Page variant="reading" className="blog-reader">
    <Link to="/blog" className="blog-back"><ArrowLeft size={17} aria-hidden="true" /> 返回博客</Link>
    {error ? <div role="alert">文章暂时无法加载。<Link to="/blog">返回博客</Link></div> : <p role="status">文章加载中…</p>}
  </Page>
  const index = posts.findIndex(item => item.slug === slug)
  const adjacent = index < 0 ? [] : [posts[index - 1], posts[index + 1]].filter((item): item is BlogEntry => Boolean(item))
  const related = posts.filter(item => item.slug !== slug && item.category === post.category && !adjacent.some(other => other.slug === item.slug)).slice(0, 2)
  const heading = splitTitle(post.title)
  const cta = nextStep[post.category] || nextStep['投资']

  async function share() {
    const url = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({ title: post!.title, url })
        setShareStatus('分享已打开')
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
        setShareStatus('链接已复制')
      } else {
        const input = document.createElement('textarea')
        input.value = url
        document.body.appendChild(input)
        input.select()
        const copied = document.execCommand?.('copy')
        input.remove()
        setShareStatus(copied ? '链接已复制' : `请复制链接：${url}`)
      }
    } catch {
      setShareStatus(`请复制链接：${url}`)
    }
  }

  const toc = body?.toc || []
  const tocLinks = toc.map(item => <li key={item.id} className={item.depth === 3 ? 'is-subsection' : ''}><a href={`#${item.id}`}>{item.title}</a></li>)

  return <Page variant="reading" className="blog-reader">
    <Link to="/blog" className="blog-back"><ArrowLeft size={17} aria-hidden="true" /> 返回博客</Link>
    <header className="blog-article-head">
      {!heading.kicker && <p className="blog-eyebrow">{post.category}</p>}
      <h1>{heading.kicker ? <><span className="blog-article-head__kicker">{heading.kicker}<span className="visually-hidden">：</span></span>{heading.clauses.map(clause => <span key={clause} className="blog-article-head__clause">{clause}</span>)}</> : post.title}</h1>
      <p className="blog-article-head__summary">{post.summary}</p>
      <div className="blog-article-head__foot">
        <div className="blog-article-head__meta"><span>发布 <time dateTime={post.publishedAt}>{dateLabel(post.publishedAt)}</time></span>{post.updatedAt && post.updatedAt !== post.publishedAt && <span>更新 <time dateTime={post.updatedAt}>{dateLabel(post.updatedAt)}</time></span>}</div>
        <div className="blog-article-actions">
          {post.visibility !== 'private' && <button type="button" onClick={share}><Share2 size={17} aria-hidden="true" /> 分享文章</button>}
          {post.visibility === 'private' && <span className="blog-private-badge"><Lock size={13} aria-hidden="true" /> 私密 · 只有解锁编辑后可见</span>}
          {auth.owner && post.source === 'cloud' && <Link to={`/blog/${post.slug}/edit`} className="blog-article-actions__edit"><PenLine size={16} aria-hidden="true" /> 编辑文章</Link>}
          <span role="status" aria-live="polite">{shareStatus}</span>
        </div>
      </div>
    </header>
    {toc.length > 0 && <details className="blog-toc-mobile"><summary>文章目录</summary><ol>{tocLinks}</ol></details>}
    <div className="blog-reader__layout">
      <div className="blog-reader__body">
        {error ? <div role="alert">文章暂时无法加载。<Link to="/blog">返回博客</Link></div> : !body ? <p role="status">文章加载中…</p> : <article className="blog-markdown" dangerouslySetInnerHTML={{ __html: body.html }} />}
        <div className="blog-article-cta"><span>下一步 / KEEP READING</span><h2>{cta.description}</h2><Link to={cta.path}>{cta.label} <ArrowRight size={18} aria-hidden="true" /></Link></div>
        <nav className="blog-adjacent" aria-label="前后文章">{adjacent.map(item => <Link key={item.slug} to={`/blog/${item.slug}`}><span>继续阅读</span><strong>{item.title}</strong></Link>)}</nav>
        {related.length > 0 && <section className="blog-related" aria-label="同主题文章"><h2>同主题文章</h2>{related.map(item => <Link key={item.slug} to={`/blog/${item.slug}`}>{item.title} <ArrowRight size={16} aria-hidden="true" /></Link>)}</section>}
      </div>
      {toc.length > 0 && <nav className="blog-toc-desktop" aria-label="文章目录"><span>本文目录</span><ol>{tocLinks}</ol></nav>}
    </div>
  </Page>
}
