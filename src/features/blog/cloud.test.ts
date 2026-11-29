import { afterEach, describe, expect, it, vi } from 'vitest'
import { uploadBlogImage } from './cloud'
import { fakeCloudApi, PASSWORD } from './fakeCloudApi'

afterEach(() => vi.unstubAllGlobals())

describe('uploadBlogImage', () => {
  it('PUTs the file straight to the presigned URL with the signed headers and returns the public URL', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const { api } = fakeCloudApi()
    const file = new File([new Uint8Array(1000)], 'chart.png', { type: 'image/png' })
    const url = await uploadBlogImage(file, PASSWORD, api)
    expect(url).toBe('https://img.test/test-1.png')
    const [target, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(target).toBe('https://storage.test/upload/test-1.png?sig=t')
    expect(init.method).toBe('PUT')
    expect(init.body).toBe(file)
    expect(init.headers).toEqual({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' })
  })

  it('rejects SVG and oversized files before asking for a ticket', async () => {
    const { api, uploads } = fakeCloudApi()
    await expect(uploadBlogImage(new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), PASSWORD, api)).rejects.toThrow(/PNG、JPG/)
    await expect(uploadBlogImage(new File([new Uint8Array(6 * 1024 * 1024)], 'big.gif', { type: 'image/gif' }), PASSWORD, api)).rejects.toThrow(/5 MB/)
    expect(uploads).toHaveLength(0)
  })

  it('reports a failed upload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('denied', { status: 403 })))
    const { api } = fakeCloudApi()
    await expect(uploadBlogImage(new File([new Uint8Array(10)], 'a.png', { type: 'image/png' }), PASSWORD, api)).rejects.toThrow(/403/)
  })
})
