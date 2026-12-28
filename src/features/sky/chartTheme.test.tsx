// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { token, useRepaintOnTheme } from './chartTheme'
import { resetSkyForTests, setSkyMode } from './useSky'

afterEach(() => { cleanup(); resetSkyForTests() })

it('昼夜切换时调用画布图表登记的上色函数，首次挂载不调用', () => {
  act(() => setSkyMode('day'))
  const paint = vi.fn()
  const ref = { current: paint }
  renderHook(() => useRepaintOnTheme(ref))
  expect(paint).not.toHaveBeenCalled()
  act(() => setSkyMode('night'))
  expect(paint).toHaveBeenCalledTimes(1)
  act(() => setSkyMode('day'))
  expect(paint).toHaveBeenCalledTimes(2)
})

it('token 读当前值，读不到时退回灰色', () => {
  document.documentElement.style.setProperty('--x', ' #123456 ')
  expect(token('--x')).toBe('#123456')
  expect(token('--not-defined')).toBe('gray')
})
