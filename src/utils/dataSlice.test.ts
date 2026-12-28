import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from './dataJson'
import { loadDataSlice } from './dataSlice'

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
const server = (files: Record<string, () => Response>) => vi.fn(async (url: RequestInfo | URL) =>
  files[String(url).split('/data/')[1]]?.() ?? new Response('', { status: 404 }))

describe('loadDataSlice', () => {
  beforeEach(() => resetDataJsonCache())

  it('切片可用时只读切片', async () => {
    const fetcher = server({ 'slice.json': () => json({ v: 1 }), 'full.json': () => json({ v: 2 }) })
    expect(await loadDataSlice('slice.json', 'full.json', body => 'v' in body, { fetcher })).toEqual({ v: 1 })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['404', undefined],
    ['静态托管回退成 HTML', () => new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } })],
    ['内容没通过校验', () => json({ old: true })],
  ])('切片缺失时回退到完整文件：%s', async (_name, slice) => {
    const fetcher = server({ ...(slice && { 'slice.json': slice }), 'full.json': () => json({ v: 2 }) })
    expect(await loadDataSlice('slice.json', 'full.json', body => 'v' in body, { fetcher })).toEqual({ v: 2 })
  })

  it('断网时不再去读完整文件', async () => {
    const fetcher = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    await expect(loadDataSlice('slice.json', 'full.json', () => true, { fetcher })).rejects.toThrow(TypeError)
    expect(fetcher).toHaveBeenCalledTimes(2) // 切片本身的一次自动重试
  })

  it('调用方放弃等待时不再去读完整文件', async () => {
    const fetcher = server({ 'slice.json': () => json({ v: 1 }) })
    const c = new AbortController()
    c.abort()
    await expect(loadDataSlice('slice.json', 'full.json', () => true, { fetcher, signal: c.signal })).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})
