// 测试用：内存里的在线博客。口令为 PASSWORD；私密文章只对带口令的请求可见。
import { BlogCloudError, type BlogCloudApi } from './cloud'
import type { CloudPost, PublicPost } from './cloudTypes'

export const PASSWORD = 'correct-horse-battery-staple-0001'

export function cloudPost(over: Partial<CloudPost> = {}): CloudPost {
  return {
    id: '22222222-2222-4222-8222-222222222222', slug: 'online-post', title: '在线文章', summary: '在线摘要', category: '投资', tags: ['在线'],
    visibility: 'public', revision: 1, publishedAt: '2026-11-20T00:00:00Z', createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z',
    content: '## 在线小节\n\n在线正文', ...over,
  }
}

function visitorView(post: CloudPost): PublicPost {
  return { slug: post.slug, title: post.title, summary: post.summary, category: post.category, tags: post.tags, publishedAt: post.publishedAt ?? post.updatedAt, updatedAt: post.updatedAt, content: post.content }
}

export function fakeCloudApi(initial: CloudPost[] = []) {
  const posts = [...initial]
  const uploads: string[] = []
  const check = (token?: string) => { if (token !== undefined && token !== PASSWORD) throw new BlogCloudError('编辑口令不正确', 401); return token === PASSWORD }
  const api: BlogCloudApi = {
    // 与服务端一致：访客只拿阅读字段
    async list(token) { const owner = check(token); return posts.filter(p => owner || p.visibility === 'public').map(p => { const { content: _c, ...meta } = owner ? p : visitorView(p); return meta }) },
    async read(slug, token) {
      const owner = check(token)
      const found = posts.find(p => p.slug === slug && (owner || p.visibility === 'public'))
      if (!found) throw new BlogCloudError('文章不存在', 404)
      return owner ? found : visitorView(found)
    },
    async readOwn(slug, token) {
      if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401)
      const found = posts.find(p => p.slug === slug)
      if (!found) throw new BlogCloudError('文章不存在', 404)
      return found
    },
    async unlock(token) { if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401) },
    async create(post, token) {
      if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401)
      if (posts.some(p => p.slug === post.slug)) throw new BlogCloudError('这个链接名已被其他文章使用，请换一个', 409)
      const saved = cloudPost({ ...post, revision: 1, publishedAt: post.visibility === 'public' ? '2026-11-29T00:00:00Z' : null })
      posts.push(saved)
      return saved
    },
    async update(post, token) {
      if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401)
      const index = posts.findIndex(p => p.id === post.id)
      if (index < 0) throw new BlogCloudError('文章不存在', 404)
      if (posts[index].revision !== post.expectedRevision) throw new BlogCloudError('文章已在别处更新', 409)
      const { expectedRevision: _r, ...fields } = post
      posts[index] = { ...posts[index], ...fields, revision: posts[index].revision + 1 }
      return posts[index]
    },
    async remove(id, expectedRevision, token) {
      if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401)
      const index = posts.findIndex(p => p.id === id && p.revision === expectedRevision)
      if (index < 0) throw new BlogCloudError('文章已在别处更新', 409)
      posts.splice(index, 1)
    },
    async imageTicket(contentType, _size, token) {
      if (!check(token)) throw new BlogCloudError('编辑口令不正确', 401)
      const name = `test-${uploads.length + 1}.${contentType.split('/')[1]}`
      uploads.push(name)
      return { uploadUrl: `https://storage.test/upload/${name}?sig=t`, publicUrl: `https://img.test/${name}`, headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=31536000, immutable' } }
    },
  }
  return { api, posts, uploads }
}
