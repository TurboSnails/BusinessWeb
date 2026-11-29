import { useCallback, useState } from 'react'
import { imageError, validSlug, validVisibility } from './cloudTypes'
import { compressImage } from './compressImage'
import type { CloudPost, CloudPostMeta, CloudPostUpdate, ImageUploadTicket, NewCloudPost, PostSummary, PostView, PublicPostMeta } from './cloudTypes'

export class BlogCloudError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

const TOKEN_KEY = 'blog-edit-token'
/** 这台设备解锁过：只是界面标记（不含口令），用来在博客页给站长显示「解锁编辑」入口 */
const OWNER_DEVICE_KEY = 'blog-owner-device'
function readOwnerDevice(): boolean {
  try { return localStorage.getItem(OWNER_DEVICE_KEY) === '1' } catch { return false }
}
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function validMeta(value: unknown): value is CloudPostMeta {
  return object(value) && typeof value.id === 'string' && validSlug(value.slug) && typeof value.title === 'string' && typeof value.summary === 'string'
    && typeof value.category === 'string' && Array.isArray(value.tags) && validVisibility(value.visibility) && Number.isSafeInteger(value.revision)
    && (value.publishedAt === null || typeof value.publishedAt === 'string') && typeof value.createdAt === 'string' && typeof value.updatedAt === 'string'
}
function validPublicMeta(value: unknown): value is PublicPostMeta {
  return object(value) && validSlug(value.slug) && typeof value.title === 'string' && typeof value.summary === 'string'
    && typeof value.category === 'string' && Array.isArray(value.tags) && typeof value.publishedAt === 'string' && typeof value.updatedAt === 'string'
}
/** 带口令的请求必须拿到完整字段；访客只拿阅读字段 */
const validSummary = (value: unknown, owner: boolean): value is PostSummary => owner ? validMeta(value) : validPublicMeta(value)
function postView(value: unknown, owner: boolean): PostView {
  if (!validSummary(value, owner) || typeof (value as Record<string, unknown>).content !== 'string') throw new BlogCloudError('云端文章格式无效', 502)
  return value as PostView
}
function fullPost(value: unknown): CloudPost { return postView(value, true) as CloudPost }

async function request(action: string, { params = {}, body, token }: { params?: Record<string, string>; body?: unknown; token?: string } = {}): Promise<unknown> {
  const base = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${base}/api/market-data/blog?${new URLSearchParams({ action, ...params })}`, {
      method: body === undefined ? 'GET' : 'POST', cache: 'no-store', signal: controller.signal,
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    let value: unknown
    try { value = await response.json() } catch { throw new BlogCloudError('博客服务未连接', response.status || 502) }
    if (!response.ok) throw new BlogCloudError(object(value) && typeof value.error === 'string' ? value.error : '博客请求失败', response.status)
    return value
  } catch (error) {
    if (error instanceof BlogCloudError) throw error
    throw new BlogCloudError(controller.signal.aborted ? '请求超时，请稍后重试' : '无法连接博客服务', 503)
  } finally {
    clearTimeout(timeout)
  }
}

export interface BlogCloudApi {
  /** 访客拿到阅读字段；带口令拿到完整字段（含私密文章） */
  list(token?: string): Promise<PostSummary[]>
  read(slug: string, token?: string): Promise<PostView>
  /** 编辑用：必须带口令，返回完整字段 */
  readOwn(slug: string, token: string): Promise<CloudPost>
  unlock(token: string): Promise<void>
  create(post: NewCloudPost, token: string): Promise<CloudPost>
  update(post: CloudPostUpdate, token: string): Promise<CloudPost>
  remove(id: string, expectedRevision: number, token: string): Promise<void>
  /** 申请图片直传地址（不传文件本身） */
  imageTicket(contentType: string, size: number, token: string): Promise<ImageUploadTicket>
}

export const blogCloudApi: BlogCloudApi = {
  async list(token) {
    const value = await request('list', { token })
    if (!object(value) || !Array.isArray(value.items) || !value.items.every(item => validSummary(item, !!token))) throw new BlogCloudError('文章列表格式无效', 502)
    return value.items as PostSummary[]
  },
  async read(slug, token) { return postView(await request('post', { params: { slug }, token }), !!token) },
  async readOwn(slug, token) { return fullPost(await request('post', { params: { slug }, token })) },
  async unlock(token) {
    const value = await request('unlock', { body: {}, token })
    if (!object(value) || value.ok !== true) throw new BlogCloudError('口令验证失败', 502)
  },
  async create(post, token) { return fullPost(await request('create', { body: post, token })) },
  async update(post, token) { return fullPost(await request('update', { body: post, token })) },
  async remove(id, expectedRevision, token) { await request('delete', { body: { id, expectedRevision }, token }) },
  async imageTicket(contentType, size, token) {
    const value = await request('image', { body: { contentType, size }, token })
    // 生产只认 https；本地开发允许指向本机的模拟存储
    const https = (url: unknown) => typeof url === 'string' && (/^https:\/\//.test(url) || (import.meta.env.DEV && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(url)))
    if (!object(value) || !https(value.uploadUrl) || !https(value.publicUrl) || !object(value.headers) || !Object.values(value.headers).every(v => typeof v === 'string'))
      throw new BlogCloudError('图片上传地址无效', 502)
    return { uploadUrl: value.uploadUrl as string, publicUrl: value.publicUrl as string, headers: value.headers as Record<string, string> }
  },
}

/**
 * 上传一张博客图片，返回公开地址：先在浏览器里压缩，再向服务端要预签名地址，最后直传 Cloudflare R2。
 * 服务端返回的 headers 已签进签名，必须原样发送。
 */
export async function uploadBlogImage(original: File, token: string, api: BlogCloudApi = blogCloudApi): Promise<string> {
  const file = await compressImage(original)
  const invalid = imageError(file.type, file.size)
  if (invalid) throw new BlogCloudError(invalid, 400)
  const ticket = await api.imageTicket(file.type, file.size, token)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 60000)
  try {
    const response = await fetch(ticket.uploadUrl, {
      method: 'PUT', body: file, signal: controller.signal, headers: ticket.headers,
    })
    if (!response.ok) throw new BlogCloudError(`图片上传失败（${response.status}）`, response.status)
    return ticket.publicUrl
  } catch (error) {
    if (error instanceof BlogCloudError) throw error
    throw new BlogCloudError(controller.signal.aborted ? '图片上传超时' : '图片上传失败，请检查网络', 503)
  } finally {
    clearTimeout(timeout)
  }
}

function storedToken(): string {
  try { return sessionStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

/**
 * 站长口令：只存在当前标签页会话（sessionStorage），关闭标签页即失效。
 * 服务端返回 401 时调用 forget() 清掉失效口令。
 */
export function useBlogOwner(api: BlogCloudApi = blogCloudApi) {
  const [token, setToken] = useState(storedToken)
  const [ownerDevice, setOwnerDevice] = useState(readOwnerDevice)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const forget = useCallback(() => {
    setToken('')
    try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* 会话存储不可用时只清内存 */ }
  }, [])

  const unlock = useCallback(async (value: string): Promise<boolean> => {
    setBusy(true)
    setError('')
    try {
      await api.unlock(value)
      setToken(value)
      try { sessionStorage.setItem(TOKEN_KEY, value) } catch { /* 仅本页有效 */ }
      try { localStorage.setItem(OWNER_DEVICE_KEY, '1') } catch { /* 记不住设备时仍可用隐藏入口 */ }
      setOwnerDevice(true)
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '口令验证失败')
      return false
    } finally {
      setBusy(false)
    }
  }, [api])

  return { token, owner: !!token, ownerDevice: ownerDevice || !!token, unlock, forget, busy, error }
}
