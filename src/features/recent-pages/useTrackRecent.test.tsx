import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it } from 'vitest'
import { readRecent } from './store'
import { useTrackRecent } from './useTrackRecent'

function Tracker() {
  useTrackRecent()
  return null
}

afterEach(() => { cleanup(); localStorage.clear() })

it.each([
  ['/invest/my-plan?view=local&private=discard', '/invest/my-plan?view=local'],
  ['/invest/my-plan?from=plan2026', '/invest/my-plan?view=local'],
  ['/invest/my-plan#ip-sizing-title', '/invest/my-plan'],
  ['/candidates?tab=research&q=discard', '/candidates?tab=research'],
  ['/directory?q=discard', '/directory'],
])('最近访问保留登记的视图，丢弃临时参数 %s', (url, expected) => {
  render(<MemoryRouter initialEntries={[url]}><Tracker /></MemoryRouter>)
  expect(readRecent()).toEqual([expected])
})
