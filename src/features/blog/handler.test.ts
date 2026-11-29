import { describe, expect, it, vi } from 'vitest'
import { createBlogPostsHandler, r2ImageSigner } from '../../../server/blog-posts'

const id = '11111111-1111-4111-8111-111111111111'
const token = 'blog-owner-token-'.repeat(3)
const auth = { authorization: `Bearer ${token}` }
const row = (over: Record<string, unknown> = {}) => ({
  id, slug: 'slow-is-fast', title: '慢即是快', summary: '摘要', category: '投资', tags: ['方法'], visibility: 'public', revision: 1,
  published_at: '2026-11-29T00:00:00Z', created_at: '2026-11-29T00:00:00Z', updated_at: '2026-11-29T00:00:00Z', content: '# 正文', ...over,
})
const fields = { id, slug: 'slow-is-fast', title: '慢即是快', summary: '摘要', category: '投资', tags: ['方法'], content: '# 正文', visibility: 'private' }

function response() {
  return { code: 0, body: null as any, text: '', headers: {} as Record<string, string>, setHeader(k: string, v: string) { this.headers[k] = v }, status(n: number) { this.code = n; return this }, json(b: unknown) { this.body = b; return b }, send(t: string) { this.text = t; return t } }
}
function setup(result: unknown = [row()], configured: string | undefined = token) {
  const db = vi.fn(async (..._args: unknown[]) => result)
  return { db, handler: createBlogPostsHandler(() => db, () => configured) }
}
async function call(handler: ReturnType<typeof setup>['handler'], request: { method?: string; headers?: Record<string, string>; query?: Record<string, string>; body?: unknown }) {
  const res = response()
  await handler({ method: 'GET', headers: {}, ...request }, res)
  return res
}

describe('blog posts handler', () => {
  it('visitors only query public posts and receive reading fields only', async () => {
    const { handler, db } = setup([row()], '')
    const res = await call(handler, { query: { action: 'list' } })
    expect(res.code).toBe(200)
    const route = String(db.mock.calls[0][0])
    expect(route).toContain('visibility=eq.public')
    expect(route).toContain('select=slug,title,summary,category,tags,published_at,updated_at&')
    expect(res.body.items[0]).toEqual({ slug: 'slow-is-fast', title: '慢即是快', summary: '摘要', category: '投资', tags: ['方法'], publishedAt: '2026-11-29T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z' })
  })

  it('a visitor reading a public post gets no id, revision, visibility or draft creation time', async () => {
    const { handler, db } = setup([row()], '')
    const res = await call(handler, { query: { action: 'post', slug: 'slow-is-fast' } })
    expect(res.code).toBe(200)
    expect(String(db.mock.calls[0][0])).not.toMatch(/select=id|revision|created_at/)
    expect(Object.keys(res.body).sort()).toEqual(['category', 'content', 'publishedAt', 'slug', 'summary', 'tags', 'title', 'updatedAt'])
  })

  it('the sitemap lists only public posts, ignores passwords and is cacheable', async () => {
    const { handler, db } = setup([{ slug: 'slow-is-fast', updated_at: '2026-11-29T08:00:00Z' }, { slug: 'Bad Slug', updated_at: 'x' }], '')
    const res = await call(handler, { query: { action: 'sitemap' } })
    expect(res.code).toBe(200)
    expect(String(db.mock.calls[0][0])).toContain('visibility=eq.public')
    expect(res.headers['Content-Type']).toMatch(/xml/)
    expect(res.headers['Cache-Control']).toMatch(/s-maxage=3600/)
    expect(res.text).toContain('<loc>https://business-web-black.vercel.app/blog/slow-is-fast</loc><lastmod>2026-11-29</lastmod>')
    expect(res.text).not.toContain('Bad Slug')
    expect(res.text.startsWith('<?xml')).toBe(true)
  })

  it('owner list includes private posts', async () => {
    const { handler, db } = setup([row({ visibility: 'private', published_at: null })])
    const res = await call(handler, { headers: auth, query: { action: 'list' } })
    expect(res.code).toBe(200)
    expect(String(db.mock.calls[0][0])).not.toContain('visibility=eq.public')
    expect(res.body.items[0]).toMatchObject({ id, visibility: 'private', revision: 1, publishedAt: null })
  })

  it('a private post looks missing to visitors', async () => {
    const { handler, db } = setup([])
    const res = await call(handler, { query: { action: 'post', slug: 'secret' } })
    expect(res.code).toBe(404)
    expect(String(db.mock.calls[0][0])).toContain('slug=eq.secret')
    expect(String(db.mock.calls[0][0])).toContain('visibility=eq.public')
  })

  it('a wrong password on a read is rejected rather than silently downgraded', async () => {
    const { handler, db } = setup()
    const res = await call(handler, { headers: { authorization: 'Bearer wrong' }, query: { action: 'list' } })
    expect(res.code).toBe(401)
    expect(db).not.toHaveBeenCalled()
  })

  it.each(['create', 'update', 'delete', 'unlock'])('rejects %s without the password before touching the database', async action => {
    const { handler, db } = setup()
    const res = await call(handler, { method: 'POST', query: { action }, body: fields })
    expect(res.code).toBe(401)
    expect(db).not.toHaveBeenCalled()
  })

  it('unlock checks the password without querying the database', async () => {
    const { handler, db } = setup()
    const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'unlock' }, body: {} })
    expect(res.body).toEqual({ ok: true })
    expect(db).not.toHaveBeenCalled()
  })

  it('create trims fields, dedupes tags and calls the create RPC', async () => {
    const { handler, db } = setup({ status: 'ok', post: row({ visibility: 'private' }) })
    const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'create' }, body: { ...fields, title: '  慢即是快 ', tags: ['方法', ' 方法 ', '复盘'] } })
    expect(res.code).toBe(200)
    expect(res.body).toMatchObject({ slug: 'slow-is-fast', content: '# 正文' })
    expect(db.mock.calls[0]).toEqual(['rpc/businessweb_create_blog_post', 'POST', {
      post_id: id, post_slug: 'slow-is-fast', post_title: '慢即是快', post_summary: '摘要', post_category: '投资', post_tags: ['方法', '复盘'], post_content: '# 正文', post_visibility: 'private',
    }])
  })

  it('update sends the expected revision; a stale revision is a 409', async () => {
    const { handler, db } = setup({ status: 'conflict' })
    const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'update' }, body: { ...fields, expectedRevision: 3 } })
    expect(res.code).toBe(409)
    expect((db.mock.calls[0][2] as Record<string, unknown>).expected_revision).toBe(3)
  })

  it('a taken slug is reported clearly', async () => {
    const { handler } = setup({ status: 'slug_taken' })
    const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'create' }, body: fields })
    expect(res.code).toBe(409)
    expect(res.body.error).toMatch(/链接名/)
  })

  it('delete requires a revision', async () => {
    const { handler, db } = setup({ status: 'ok' })
    const bad = await call(handler, { method: 'POST', headers: auth, query: { action: 'delete' }, body: { id } })
    expect(bad.code).toBe(400)
    const ok = await call(handler, { method: 'POST', headers: auth, query: { action: 'delete' }, body: { id, expectedRevision: 2 } })
    expect(ok.code).toBe(200)
    expect(db.mock.calls[0]).toEqual(['rpc/businessweb_delete_blog_post', 'POST', { post_id: id, expected_revision: 2 }])
  })

  it.each([
    { slug: 'Bad Slug' }, { slug: '../x' }, { title: ' ' }, { category: '' }, { content: '  ' }, { visibility: 'friends' },
    { tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }, { content: '中'.repeat(350000) },
  ])('rejects invalid fields %o before touching the database', async patch => {
    const { handler, db } = setup()
    const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'create' }, body: { ...fields, ...patch } })
    expect([400, 413]).toContain(res.code)
    expect(db).not.toHaveBeenCalled()
  })

  it.each<Record<string, string>>([{ action: 'post', slug: '../secret' }, { action: 'post' }, { action: 'nope' }])('rejects invalid query %o', async query => {
    const { handler, db } = setup()
    const res = await call(handler, { query })
    expect([400, 404]).toContain(res.code)
    expect(db).not.toHaveBeenCalled()
  })

  it('writes must use POST and reads must use GET', async () => {
    const { handler } = setup()
    expect((await call(handler, { headers: auth, query: { action: 'create' } })).code).toBe(405)
    expect((await call(handler, { method: 'POST', headers: auth, query: { action: 'list' } })).code).toBe(405)
  })

  it('an unconfigured or short password disables writing', async () => {
    const { handler } = setup([], 'short')
    expect((await call(handler, { method: 'POST', headers: { authorization: 'Bearer short' }, query: { action: 'unlock' } })).code).toBe(503)
  })

  it('other origins are refused', async () => {
    const { handler, db } = setup()
    const res = await call(handler, { method: 'POST', headers: { ...auth, origin: 'https://evil.example' }, query: { action: 'unlock' } })
    expect(res.code).toBe(403)
    expect(db).not.toHaveBeenCalled()
  })

  describe('image upload tickets', () => {
    const ticket = { uploadUrl: 'https://acct.r2.cloudflarestorage.com/b/k?X-Amz-Signature=x', publicUrl: 'https://img.example.com/k', headers: { 'Content-Type': 'image/png' } }
    function withSigner() {
      const signer = vi.fn(async (_key: string, _type: string) => ticket)
      const db = vi.fn()
      const handler = createBlogPostsHandler(() => db, () => token, () => signer, () => new Date('2026-11-29T08:00:00Z'))
      return { handler, signer, db }
    }

    it('requires the password', async () => {
      const { handler, signer } = withSigner()
      const res = await call(handler, { method: 'POST', query: { action: 'image' }, body: { contentType: 'image/png', size: 1000 } })
      expect(res.code).toBe(401)
      expect(signer).not.toHaveBeenCalled()
    })

    it('signs a random key under blog/<year>/<month>/ with the right extension', async () => {
      const { handler, signer, db } = withSigner()
      const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'image' }, body: { contentType: 'image/jpeg', size: 1000 } })
      expect(res.code).toBe(200)
      expect(res.body).toEqual(ticket)
      expect(signer.mock.calls[0][0]).toMatch(/^blog\/2026\/11\/[0-9a-f-]{36}\.jpg$/)
      expect(signer.mock.calls[0][1]).toBe('image/jpeg')
      expect(db).not.toHaveBeenCalled()
    })

    it.each([
      [{ contentType: 'image/svg+xml', size: 10 }, 400], [{ contentType: 'constructor', size: 10 }, 400],
      [{ contentType: 'image/png', size: 0 }, 400], [{ contentType: 'image/png', size: 6 * 1024 * 1024 }, 413],
    ])('rejects %o', async (body, code) => {
      const { handler, signer } = withSigner()
      const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'image' }, body })
      expect(res.code).toBe(code)
      expect(signer).not.toHaveBeenCalled()
    })

    it('an unconfigured R2 reports 503', async () => {
      const handler = createBlogPostsHandler(() => vi.fn(), () => token, () => r2ImageSigner({}))
      const res = await call(handler, { method: 'POST', headers: auth, query: { action: 'image' }, body: { contentType: 'image/png', size: 10 } })
      expect(res.code).toBe(503)
    })
  })

  describe('r2ImageSigner', () => {
    const env = {
      R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef', R2_ACCESS_KEY_ID: 'key-id', R2_SECRET_ACCESS_KEY: 'secret',
      R2_BUCKET: 'businessweb-images', R2_PUBLIC_BASE_URL: 'https://img.example.com/',
    }
    it('presigns a path-style PUT with content-type and cache-control signed', async () => {
      const result = await r2ImageSigner(env, () => new Date('2026-11-29T08:00:00Z'))('blog/2026/11/a.png', 'image/png')
      const url = new URL(result.uploadUrl)
      expect(url.host).toBe('0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com')
      expect(url.pathname).toBe('/businessweb-images/blog/2026/11/a.png')
      expect(url.searchParams.get('X-Amz-Credential')).toBe('key-id/20261129/auto/s3/aws4_request')
      expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('cache-control;content-type;host')
      expect(url.searchParams.get('X-Amz-Expires')).toBe('600')
      expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/)
      expect(result.publicUrl).toBe('https://img.example.com/blog/2026/11/a.png')
      expect(result.headers).toEqual({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' })
    })
    it.each([{ R2_PUBLIC_BASE_URL: 'http://img.example.com' }, { R2_ACCOUNT_ID: 'not-an-account' }, { R2_BUCKET: 'Bad_Bucket' }, { R2_SECRET_ACCESS_KEY: '' }])('refuses incomplete config %o', patch => {
      expect(() => r2ImageSigner({ ...env, ...patch })).toThrow('图片存储尚未配置')
    })
  })
})
