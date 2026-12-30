import { blogMarkdownLoaders } from './generated-catalog'
import { publishedManifest } from './generated-manifest'

export interface BlogEntry {
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  publishedAt: string
  updatedAt?: string
  file: string
  sourceFile?: string
  sourceUrl?: string
  status: 'published' | 'draft'
  /** 仅在线文章有：private 只对站长可见 */
  visibility?: 'public' | 'private'
  /** 在线文章（Supabase）为 cloud；构建时打包的为 static（缺省） */
  source?: 'static' | 'cloud'
}

/** 列表和正文共用同一套报告标题。期间是报告覆盖的日期，和发布日期分开。 */
export function reportTitle(title: string) {
  const match = title.match(/^(周报|财报)｜([^：]+)：(.+)$/)
  return match ? { type: match[1], period: match[2], subject: match[3], clauses: match[3].split(/(?<=，)/) } : null
}

const entries = publishedManifest

export function publishedPosts(posts: BlogEntry[] = entries): BlogEntry[] {
  return posts.filter(post => post.status === 'published').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.slug.localeCompare(b.slug))
}

export function findBlogPost(slug: string, posts: BlogEntry[] = entries): BlogEntry | undefined {
  return publishedPosts(posts).find(post => post.slug === slug)
}

export async function loadBlogMarkdown(file: string): Promise<string> {
  if (!/^src\/content\/blog\/posts\/[a-z0-9-]+\.md$/.test(file)) throw new Error('Invalid blog article path')
  const loader = blogMarkdownLoaders[file]
  if (!loader) throw new Error('Blog article content is unavailable')
  return String(await loader())
}

/** 在线文章转成列表条目：访客数据没有可见性字段（一定是公开）；从未公开过的私密稿按最后修改日期排 */
export function cloudEntry(post: { slug: string; title: string; summary: string; category: string; tags: string[]; publishedAt: string | null; updatedAt: string; visibility?: 'public' | 'private' }): BlogEntry {
  const published = (post.publishedAt || post.updatedAt).slice(0, 10)
  const updated = post.updatedAt.slice(0, 10)
  return {
    slug: post.slug, title: post.title, summary: post.summary, category: post.category, tags: post.tags,
    publishedAt: published, updatedAt: post.publishedAt && updated > published ? updated : undefined,
    file: '', status: 'published', visibility: post.visibility ?? 'public', source: 'cloud',
  }
}

/** 合并构建时文章与在线文章；同名链接以构建时文章为准 */
export function mergePosts(staticPosts: BlogEntry[], cloudPosts: BlogEntry[]): BlogEntry[] {
  const taken = new Set(staticPosts.map(post => post.slug))
  return publishedPosts([...staticPosts, ...cloudPosts.filter(post => !taken.has(post.slug))])
}
