import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCccCloud } from './useCccCloud'

const observations = Array.from({ length: 2500 }, (_, i) => [new Date(Date.UTC(2016, 0, i+1)).toISOString().slice(0,10), 700])
const archive = { series:'BAMLH0A3HYC', unit:'bp', observations, asOf:observations.at(-1)?.[0] }

afterEach(() => vi.unstubAllGlobals())

describe('CCC 私有存档直读', () => {
  it('静态站不发请求，首次授权后与重新打开页面都使用 Cookie 直读，可断开', async () => {
    let active = false
    const request = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.credentials).toBe('same-origin')
      expect(init.cache).toBe('no-store')
      if (init.method === 'POST') {
        expect(init.headers).toEqual({Authorization:'Bearer code'})
        active = true
        return Response.json({connected:true})
      }
      expect(init.headers).toBeUndefined()
      if (init.method === 'DELETE') active = false
      return Response.json(active ? archive : {connected:false})
    })
    vi.stubGlobal('fetch', request)
    const page = renderHook((enabled:boolean) => useCccCloud(enabled), {initialProps:false})
    expect(request).not.toHaveBeenCalled()
    page.rerender(true)
    await waitFor(() => expect(page.result.current?.status).toBe('locked'))
    await act(async () => { await page.result.current?.run('connect','code') })
    expect(page.result.current?.rows).toHaveLength(2500)
    page.unmount()
    const reopened = renderHook(() => useCccCloud(true))
    await waitFor(() => expect(reopened.result.current?.status).toBe('ready'))
    await act(async () => { await reopened.result.current?.run('disconnect') })
    expect(reopened.result.current?.rows).toBeUndefined()
    expect(request.mock.calls.map(([,i])=>i.method)).toEqual(['GET','POST','GET','GET','DELETE'])
  })

  it('拒绝错误读数和网络故障，重试后可重新取得数据', async () => {
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({...archive,unit:'%'}))
      .mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json(archive)))
    const page = renderHook(() => useCccCloud(true))
    await waitFor(() => expect(page.result.current?.error).toMatch(/校验失败/))
    await act(async () => { await page.result.current?.run('read') })
    expect(page.result.current?.error).toMatch(/暂时无法/)
    await act(async () => { await page.result.current?.run('read') })
    expect(page.result.current?.status).toBe('ready')
  })
})
