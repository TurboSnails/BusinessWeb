// @vitest-environment jsdom
// useUpcoming：空候选不请求；成功计 7 日家数；失败/过期 count 为 null 不报 0。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useUpcoming } from './useUpcoming'
import { resetEarningsCalendarCache } from '../earnings/loadCalendar'
import { resetDataJsonCache } from '../../utils/dataJson'
import type { CandidateItem } from '../candidates/validation'

const NOW = new Date('2026-11-14T17:00:00Z')
const ITEM: CandidateItem = { market: 'ndx', code: 'NVDA', addedAt: '2026-10-01T00:00:00Z' }
const entry = { market: 'us', code: 'NVDA', name: '英伟达', date: '2026-11-19', time: 'amc', confirmed: true, dateSource: 'yahoo', period: 'FY2027Q3', consensus: null, lastYear: null, history: [], result: null, marketCap: null, research: null, asOf: '2026-11-14' }
const far = { ...entry, code: 'WMT', name: '沃尔玛', date: '2026-12-20' }
const CAL = {
  schemaVersion: 1, generatedAt: '2026-11-14T12:22:01Z', today: '2026-11-14',
  window: { start: '2026-10-31', end: '2026-12-26' }, sources: {}, seasons: {}, cnNotices: [],
  items: [entry, far],
}

afterEach(() => {
  resetEarningsCalendarCache()
  resetDataJsonCache()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** 只冻 Date，不冻 Promise/定时器，避免 waitFor 挂死 */
const freezeNow = (at: Date): void => {
  vi.useFakeTimers({ now: at, toFake: ['Date'] })
}

describe('useUpcoming', () => {
  it('空候选不请求，count 为 0', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { result } = renderHook(() => useUpcoming([]))
    expect(result.current).toEqual({ count: 0, loading: false })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('成功：按交易所当地日含今天 7 天计家数（WMT 在窗外）', async () => {
    freezeNow(NOW)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CAL })))
    const { result } = renderHook(() => useUpcoming([ITEM, { market: 'us', code: 'WMT', addedAt: '2026-10-01T00:00:00Z' }]))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.count).toBe(1)
  })

  it('失败：count 为 null，不报 0', async () => {
    freezeNow(NOW)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => ({}) })))
    const { result } = renderHook(() => useUpcoming([ITEM]))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.count).toBeNull()
  })

  it('日历过期：count 为 null，不报 0', async () => {
    freezeNow(new Date('2026-11-20T12:00:00Z')) // generatedAt +6 天 → stale
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => CAL })))
    const { result } = renderHook(() => useUpcoming([ITEM]))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.count).toBeNull()
  })

  it('加载中：count 为 null、loading true', () => {
    freezeNow(NOW)
    let finish: (() => void) | undefined
    vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => {
      finish = () => resolve({ ok: true, json: async () => CAL })
    })))
    const { result } = renderHook(() => useUpcoming([ITEM]))
    expect(result.current).toEqual({ count: null, loading: true })
    finish?.()
  })
})
