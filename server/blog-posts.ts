// 在线博客：/api/market-data/blog?action=…（聚合路由惰性加载，不增加顶层函数数量）。
// 读：所有人可读公开文章；带有效口令的请求还能读私密文章。写：必须带口令。
// 私密文章对匿名请求一律返回 404，不暴露是否存在。日志不输出正文与口令。
import { randomUUID } from 'node:crypto'
import { presignUrl } from './s3-presign.js'
import { authenticated, cloudDatabase, CloudError, object, uuid } from './knowledge/cloud.js'
import type { Database } from './knowledge/cloud.js'
import { fieldsError, IMAGE_TYPES, imageError, MAX_LIST, MAX_POST_BYTES, normalizeFields, validSlug, validVisibility } from '../src/features/blog/cloudTypes.js'
import type { CloudPost, CloudPostFields, CloudPostMeta, ImageUploadTicket, PublicPost, PublicPostMeta } from '../src/features/blog/cloudTypes.js'

/** 给对象键签发一次性上传地址，并给出公开读取地址 */
export type ImageSigner = (key: string, contentType: string) => Promise<ImageUploadTicket>

const IMAGE_CACHE = 'public, max-age=31536000, immutable'
const UPLOAD_EXPIRES = 600

/**
 * Cloudflare R2：SigV4 预签名 PUT（path-style，region=auto）。Content-Type 与 Cache-Control 签进签名，
 * 浏览器换类型会 403。公开地址走 R2_PUBLIC_BASE_URL（绑定的自定义域名；r2.dev 只适合开发）。
 */
export function r2ImageSigner(env: Record<string, string | undefined> = process.env, now: () => Date = () => new Date()): ImageSigner {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: bucket, R2_PUBLIC_BASE_URL: publicBase } = env
  let base: string
  try {
    const u = new URL(publicBase || '')
    if (u.protocol !== 'https:' || u.search || u.hash || u.username || u.password) throw new Error()
    base = u.href.replace(/\/$/, '')
  } catch { throw new CloudError(503, '图片存储尚未配置') }
  if (!account || !/^[a-f0-9]{32}$/.test(account) || !accessKeyId || !secretAccessKey || !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new CloudError(503, '图片存储尚未配置')
  return async (key, contentType) => {
    const headers = { 'Content-Type': contentType, 'Cache-Control': IMAGE_CACHE }
    const uploadUrl = presignUrl({
      method: 'PUT', host: `${account}.r2.cloudflarestorage.com`, path: `/${bucket}/${key}`, region: 'auto',
      accessKeyId, secretAccessKey, date: now(), expiresSeconds: UPLOAD_EXPIRES, headers,
    })
    return { uploadUrl, publicUrl: `${base}/${key}`, headers }
  }
}

type HeaderValue = string | string[] | undefined
type Request = { method?: string; headers: Record<string, HeaderValue>; query?: Record<string, HeaderValue>; body?: unknown }
type Response = { setHeader(name: string, value: string): unknown; status(code: number): Response; json(body: unknown): unknown; send?(body: string): unknown }

const origins = ['https://business-web-black.vercel.app', 'https://turbosnails.github.io']
/** sitemap 里文章的规范地址（与前端 SITE_ORIGIN 一致） */
const SITE = origins[0]
const xmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const META = 'id,slug,title,summary,category,tags,visibility,revision,published_at,created_at,updated_at'
/** 访客只拿阅读需要的字段：不含编号、版本号、草稿创建时间与可见性 */
const PUBLIC_META = 'slug,title,summary,category,tags,published_at,updated_at'

function publicMeta(value: unknown): PublicPostMeta {
  if (!object(value) || !validSlug(value.slug) || typeof value.title !== 'string' || typeof value.summary !== 'string' || typeof value.category !== 'string'
    || !Array.isArray(value.tags) || !value.tags.every(tag => typeof tag === 'string') || typeof value.published_at !== 'string' || typeof value.updated_at !== 'string')
    throw new CloudError(502, '云端文章格式无效')
  return { slug: value.slug, title: value.title, summary: value.summary, category: value.category, tags: value.tags as string[], publishedAt: value.published_at, updatedAt: value.updated_at }
}
function publicPost(value: unknown): PublicPost {
  const meta = publicMeta(value)
  if (!object(value) || typeof value.content !== 'string') throw new CloudError(502, '云端文章正文无效')
  return { ...meta, content: value.content }
}

function metadata(value: unknown): CloudPostMeta {
  if (!object(value) || !uuid(value.id) || !validSlug(value.slug) || typeof value.title !== 'string' || typeof value.summary !== 'string' || typeof value.category !== 'string'
    || !Array.isArray(value.tags) || !value.tags.every(tag => typeof tag === 'string') || !validVisibility(value.visibility)
    || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 || (value.published_at !== null && typeof value.published_at !== 'string')
    || typeof value.created_at !== 'string' || typeof value.updated_at !== 'string')
    throw new CloudError(502, '云端文章格式无效')
  return {
    id: value.id, slug: value.slug, title: value.title, summary: value.summary, category: value.category, tags: value.tags as string[],
    visibility: value.visibility, revision: value.revision as number, publishedAt: value.published_at as string | null, createdAt: value.created_at, updatedAt: value.updated_at,
  }
}
function fullPost(value: unknown): CloudPost {
  const meta = metadata(value)
  if (!object(value) || typeof value.content !== 'string') throw new CloudError(502, '云端文章正文无效')
  return { ...meta, content: value.content }
}

function bodyOf(req: Request): Record<string, unknown> {
  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? '')
  if (Buffer.byteLength(raw) > MAX_POST_BYTES * 6 + 8192) throw new CloudError(413, '请求过大')
  let body = req.body
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { throw new CloudError(400, '无效 JSON') }
  }
  if (!object(body)) throw new CloudError(400, '文章格式无效')
  return body
}
function fieldsOf(body: Record<string, unknown>): CloudPostFields {
  const shapeError = fieldsError(body)
  if (shapeError) throw new CloudError(shapeError.includes('1 MiB') ? 413 : 400, shapeError)
  const fields = normalizeFields(body as unknown as CloudPostFields)
  const error = fieldsError(fields as unknown as Record<string, unknown>)
  if (error) throw new CloudError(400, error)
  return fields
}
function revisionOf(body: Record<string, unknown>): number {
  if (!Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < 1) throw new CloudError(400, '文章版本无效')
  return body.expectedRevision as number
}
function rpcResult(result: unknown): Record<string, unknown> {
  if (!object(result)) throw new CloudError(502, '文章保存响应无效')
  if (result.status === 'conflict') throw new CloudError(409, '文章已在别处更新，请先复制或下载你的修改，再重新加载')
  if (result.status === 'slug_taken') throw new CloudError(409, '这个链接名已被其他文章使用，请换一个')
  if (result.status === 'missing') throw new CloudError(404, '文章不存在')
  if (result.status !== 'ok') throw new CloudError(502, '文章保存失败')
  return result
}

export function createBlogPostsHandler(
  database: () => Database = cloudDatabase,
  writeToken: () => string | undefined = () => process.env.BLOG_WRITE_TOKEN || process.env.COMPANY_NOTES_WRITE_TOKEN,
  imageSigner: () => ImageSigner = () => r2ImageSigner(),
  now: () => Date = () => new Date(),
) {
  return async (req: Request, res: Response): Promise<unknown> => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Vary', 'Origin, Authorization')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const origin = req.headers.origin
    if (typeof origin === 'string' && origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (origin && (typeof origin !== 'string' || !origins.includes(origin))) return res.status(403).json({ error: '访问来源不允许' })
    if (req.method === 'OPTIONS') return res.status(origin ? 200 : 403).json({})
    try {
      const action = req.query?.action
      if (typeof action !== 'string' || !['list', 'post', 'sitemap', 'unlock', 'create', 'update', 'delete', 'image'].includes(action)) throw new CloudError(404, '博客接口不存在')
      const writing = ['unlock', 'create', 'update', 'delete', 'image'].includes(action)
      if (req.method !== (writing ? 'POST' : 'GET')) throw new CloudError(405, writing ? '编辑使用 POST 请求' : '阅读使用 GET 请求')

      // 读请求带了口令就校验：错口令返回 401，便于前端清掉失效口令；不带口令按访客处理。
      const authorization = req.headers.authorization
      let owner = false
      if (writing || authorization !== undefined) {
        const token = writeToken()
        if (!token || token.length < 32) throw new CloudError(503, '博客编辑口令尚未配置')
        if (!authenticated(authorization, token)) throw new CloudError(401, '编辑口令不正确')
        owner = true
      }
      const visibleOnly = owner ? '' : '&visibility=eq.public'

      if (action === 'unlock') return res.status(200).json({ ok: true })
      if (action === 'sitemap') {
        // 只列公开文章（不看口令）。/blog-sitemap.xml 由 vercel.json 改写到这里；robots.txt 引用它
        const rows = await database()(`businessweb_blog_posts?select=slug,updated_at&visibility=eq.public&order=published_at.desc&limit=5000`)
        if (!Array.isArray(rows)) throw new CloudError(502, '文章列表无效')
        const urls = rows.filter(row => object(row) && validSlug(row.slug) && typeof row.updated_at === 'string')
          .map(row => `  <url><loc>${xmlEscape(`${SITE}/blog/${row.slug}`)}</loc><lastmod>${xmlEscape(String(row.updated_at).slice(0, 10))}</lastmod></url>`)
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}${urls.length ? '\n' : ''}</urlset>\n`
        res.setHeader('Content-Type', 'application/xml; charset=utf-8')
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400')
        const ok = res.status(200)
        return ok.send ? ok.send(xml) : ok.json({ xml })
      }
      if (action === 'list') {
        const rows = await database()(`businessweb_blog_posts?select=${owner ? META : PUBLIC_META}${visibleOnly}&order=published_at.desc.nullsfirst,updated_at.desc,slug.asc&limit=${MAX_LIST + 1}`)
        if (!Array.isArray(rows)) throw new CloudError(502, '文章列表无效')
        const items = rows.slice(0, MAX_LIST).map(row => owner ? metadata(row) : publicMeta(row))
        return res.status(200).json({ items, hasMore: rows.length > MAX_LIST })
      }
      if (action === 'post') {
        const slug = req.query?.slug
        if (!validSlug(slug)) throw new CloudError(400, '文章链接无效')
        const rows = await database()(`businessweb_blog_posts?slug=eq.${slug}&select=${owner ? META : PUBLIC_META},content${visibleOnly}`)
        if (!Array.isArray(rows)) throw new CloudError(502, '文章读取失败')
        if (!rows.length) throw new CloudError(404, '文章不存在')
        return res.status(200).json(owner ? fullPost(rows[0]) : publicPost(rows[0]))
      }

      const body = bodyOf(req)
      if (action === 'image') {
        // 只签发地址，文件由浏览器直传 R2，不经过函数（Vercel 请求体上限 4.5 MB）
        const invalid = imageError(body.contentType, body.size)
        if (invalid) throw new CloudError(invalid.includes('5 MB') ? 413 : 400, invalid)
        const date = now()
        const key = `blog/${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${IMAGE_TYPES[body.contentType as string]}`
        return res.status(200).json(await imageSigner()(key, body.contentType as string))
      }
      if (!uuid(body.id)) throw new CloudError(400, '文章编号无效')
      if (action === 'delete') {
        rpcResult(await database()('rpc/businessweb_delete_blog_post', 'POST', { post_id: body.id, expected_revision: revisionOf(body) }))
        return res.status(200).json({ ok: true })
      }
      const fields = fieldsOf(body)
      const args = {
        post_id: body.id, post_slug: fields.slug, post_title: fields.title, post_summary: fields.summary, post_category: fields.category,
        post_tags: fields.tags, post_content: fields.content, post_visibility: fields.visibility,
      }
      const result = action === 'create'
        ? await database()('rpc/businessweb_create_blog_post', 'POST', args)
        : await database()('rpc/businessweb_update_blog_post', 'POST', { ...args, expected_revision: revisionOf(body) })
      return res.status(200).json(fullPost(rpcResult(result).post))
    } catch (e) {
      return res.status(e instanceof CloudError ? e.status : 500).json({ error: e instanceof CloudError ? e.message : '博客服务请求失败' })
    }
  }
}

export default createBlogPostsHandler()
