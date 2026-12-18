import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useHealthRefresh } from './useHealthRefresh'

afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers()})
it('可见时定期复核，后台不重复请求，返回时补一次',()=>{
  vi.useFakeTimers()
  const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(false)
  const {result,unmount}=renderHook(useHealthRefresh)
  act(()=>vi.advanceTimersByTime(30*60000))
  expect(result.current).toBe(1)
  hidden.mockReturnValue(true)
  act(()=>vi.advanceTimersByTime(90*60000))
  expect(result.current).toBe(1)
  hidden.mockReturnValue(false)
  act(()=>{document.dispatchEvent(new Event('visibilitychange'));document.dispatchEvent(new Event('visibilitychange'))})
  expect(result.current).toBe(2)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
