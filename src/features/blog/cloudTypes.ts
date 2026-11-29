// 在线博客文章（Supabase）。服务端 server/blog-posts.ts 与前端共用这份校验，保持两端口径一致。
export type BlogVisibility = 'public' | 'private'

export type CloudPostMeta = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  visibility: BlogVisibility
  revision: number
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}
export type CloudPost = CloudPostMeta & { content: string }

/** 访客看到的文章：只有阅读需要的字段（公开文章一定有发布时间） */
export type PublicPostMeta = Pick<CloudPostMeta, 'slug' | 'title' | 'summary' | 'category' | 'tags' | 'updatedAt'> & { publishedAt: string }
export type PublicPost = PublicPostMeta & { content: string }
/** 列表与阅读接口的返回：访客拿到 PublicPostMeta，站长拿到完整的 CloudPostMeta */
export type PostSummary = PublicPostMeta | CloudPostMeta
export type PostView = PublicPost | CloudPost
export const isOwnerView = <T extends PostSummary>(post: T): post is T & CloudPostMeta => 'id' in post && 'revision' in post

/** 新建与修改共用的可编辑字段 */
export type CloudPostFields = {
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  content: string
  visibility: BlogVisibility
}
export type NewCloudPost = CloudPostFields & { id: string }
export type CloudPostUpdate = CloudPostFields & { id: string; expectedRevision: number }

export const MAX_POST_BYTES = 1024 * 1024
export const MAX_LIST = 200
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

const utf8Bytes = (value: string): number => new TextEncoder().encode(value).length

export const validSlug = (value: unknown): value is string => typeof value === 'string' && value.length <= 80 && SLUG_PATTERN.test(value)
export const validVisibility = (value: unknown): value is BlogVisibility => value === 'public' || value === 'private'

/** 返回第一条错误；全部合法时返回 null。服务端在写库前、前端在提交前各跑一次。 */
export function fieldsError(value: Record<string, unknown>): string | null {
  if (!validSlug(value.slug)) return '链接名只能用小写字母、数字和连字符，最多 80 个字符'
  if (typeof value.title !== 'string' || !value.title.trim() || value.title.trim().length > 200) return '标题不能为空，最多 200 字'
  if (typeof value.summary !== 'string' || value.summary.length > 500) return '摘要最多 500 字'
  if (typeof value.category !== 'string' || !value.category.trim() || value.category.trim().length > 30) return '栏目不能为空，最多 30 字'
  if (!Array.isArray(value.tags) || value.tags.length > 10 || !value.tags.every(tag => typeof tag === 'string' && tag.trim() && tag.length <= 30)) return '标签最多 10 个，每个最多 30 字'
  if (typeof value.content !== 'string' || !value.content.trim()) return '正文不能为空'
  if (utf8Bytes(value.content) > MAX_POST_BYTES) return '正文超过 1 MiB'
  if (!validVisibility(value.visibility)) return '请选择公开或私密'
  return null
}

/** 去掉首尾空白、空标签和重复标签 */
export function normalizeFields(value: CloudPostFields): CloudPostFields {
  return {
    slug: value.slug.trim(),
    title: value.title.trim(),
    summary: value.summary.trim(),
    category: value.category.trim(),
    tags: [...new Set(value.tags.map(tag => tag.trim()).filter(Boolean))],
    content: value.content,
    visibility: value.visibility,
  }
}

/** 博客图片：Cloudflare R2（浏览器凭预签名地址直传）。不收 SVG（可内嵌脚本）。 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
/** uploadUrl 用 PUT 上传，headers 必须原样带上（已签进签名）；publicUrl 是读者访问地址 */
export type ImageUploadTicket = { uploadUrl: string; publicUrl: string; headers: Record<string, string> }

export function imageError(contentType: unknown, size: unknown): string | null {
  if (typeof contentType !== 'string' || !Object.hasOwn(IMAGE_TYPES, contentType)) return '只支持 PNG、JPG、GIF、WebP 图片'
  if (!Number.isSafeInteger(size) || Number(size) < 1) return '图片文件为空'
  if (Number(size) > MAX_IMAGE_BYTES) return '图片超过 5 MB，请压缩后再上传'
  return null
}
