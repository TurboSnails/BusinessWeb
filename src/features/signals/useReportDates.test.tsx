import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { resetEarningsCalendarCache } from '../earnings/loadCalendar'
import { useReportDates } from './useReportDates'

const company = { market: 'ndx', code: 'GRMN', asOf: '研究2026-09-02' }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); resetEarningsCalendarCache() })

it('列表只读一次日期索引，跨日继续排除未来财报', async () => {
  const fetcher = vi.fn(async () => Response.json({ version: 1, rows: [
    ['US.GRMN', '2026-09-01', null], ['US.GRMN', '2026-10-01', 'Q3'],
  ] }))
  vi.stubGlobal('fetch', fetcher)
  const { result, rerender } = renderHook(day => useReportDates(day, true, 'index'), { initialProps: '2026-09-30' })
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(result.current.of(company).kind).toBe('current')
  rerender('2026-10-01')
  expect(result.current.of(company)).toMatchObject({ kind: 'stale', report: { date: '2026-10-01', period: 'Q3' } })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('坏索引回退到两份原始文件，保留部分读取失败提示和可用的披露日', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('report-dates.json')) return Response.json({ version: 1, rows: [['US.GRMN', '2026-02-30', null]] })
    if (url.endsWith('earnings-calendar.json')) return Response.json({ schemaVersion: 1, generatedAt: '2026-10-03', items: [], officialReports: { us: { GRMN: '2026-10-02' } } })
    return new Response('', { status: 404 })
  })
  const { result } = renderHook(() => useReportDates('2026-10-05', true, 'index'))
  await waitFor(() => expect(result.current.status).toBe('failed'))
  expect(result.current.of(company)).toMatchObject({ kind: 'stale', report: { date: '2026-10-02' } })
})

it('索引超时直接结束加载，不再请求完整文件', async () => {
  const fetcher = vi.fn(async () => { throw new DOMException('请求超时', 'TimeoutError') })
  vi.stubGlobal('fetch', fetcher)
  const { result } = renderHook(() => useReportDates('2026-10-05', true, 'index'))
  await waitFor(() => expect(result.current.status).toBe('failed'))
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(result.current.of(company).kind).toBe('unknown')
})
