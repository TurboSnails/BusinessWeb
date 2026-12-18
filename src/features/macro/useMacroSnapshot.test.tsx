import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { resetMacroSnapshotCache, useMacroSnapshot } from './useMacroSnapshot'

const snapshot = (value: number) => ({
  generatedAt: '2026-12-18',
  series: { vix: { latest: { date: '2026-12-17', value }, history: [], unit: '' } },
})

beforeEach(() => {
  resetDataJsonCache()
  resetMacroSnapshotCache()
})
afterEach(() => {
  cleanup()
  resetDataJsonCache()
  resetMacroSnapshotCache()
  vi.unstubAllGlobals()
})

it('市场快览自动核验与宏观温度手动刷新共享同一版本，切页后保留最新值', async () => {
  const live = vi.fn().mockResolvedValueOnce({ us: snapshot(23) }).mockResolvedValueOnce({ us: snapshot(32) })
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    Response.json(String(url).endsWith('/api/macro') ? await live() : snapshot(19))))
  const watch = renderHook(() => useMacroSnapshot())
  const monitor = renderHook(() => useMacroSnapshot({ auto: false }))
  await waitFor(() => expect(monitor.result.current.snap?.series.vix.latest.value).toBe(23))
  expect(watch.result.current.snap).toBe(monitor.result.current.snap)
  await act(async () => {
    await Promise.all([monitor.result.current.refresh(), watch.result.current.refresh()])
  })
  expect(watch.result.current.snap?.series.vix.latest.value).toBe(32)
  watch.unmount()
  const back = renderHook(() => useMacroSnapshot())
  expect(back.result.current.snap).toBe(monitor.result.current.snap)
  expect(live).toHaveBeenCalledTimes(2)
})

it('刷新失败时两页都保留最近一份读数，明确标记降级', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    String(url).endsWith('/api/macro') ? new Response('{}', { status: 503 }) : Response.json(snapshot(20))))
  const watch = renderHook(() => useMacroSnapshot())
  const monitor = renderHook(() => useMacroSnapshot({ auto: false }))
  await waitFor(() => expect(watch.result.current.live).toBe('fallback'))
  expect(monitor.result.current.notice).toContain('刷新失败')
  expect(monitor.result.current.snap?.series.vix.latest.value).toBe(20)
})
