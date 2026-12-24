// @ts-ignore Node 测试环境
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDay } from '../components/DecisionDialog'

// 财报日期用注入的数据：只有这一家「今天」披露，其余没有任何财报记录，不依赖线上读数
const event = {
  market: 'us', code: 'AAPL', name: '苹果', date: localDay(), period: 'FY2099Q1', periodEnd: null, forecasts: [],
  result: { asOf: localDay(), epsActual: 1, revenueActual: null, currency: 'USD', source: 'test', revenuePeriodEnd: null },
}
const INJECTED: Record<string, unknown> = {
  'earnings-track.json': { schemaVersion: 1, asOf: localDay(), events: [event] },
  'earnings-calendar.json': { schemaVersion: 1, asOf: localDay(), items: [] },
}
beforeEach(() => {
  vi.resetModules()
  sessionStorage.clear()
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const rel = String(url).replace(/^.*?data\//, '')
    if (INJECTED[rel]) return { ok: true, status: 200, json: async () => INJECTED[rel] } as Response
    try {
      const text = readFileSync(resolve('public/data', rel), 'utf8')
      return { ok: true, status: 200, json: async () => JSON.parse(text) } as Response
    } catch {
      return { ok: false, status: 404, json: async () => ({}) } as Response
    }
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('公司库：财报后未更新', () => {
  it('名称下写出财报日与研究日；可筛选并写入 URL，清除后恢复', async () => {
    const { default: ResearchNotes } = await import('./ResearchNotes')
    const router = createMemoryRouter([{ path: '/research-notes', element: <ResearchNotes /> }], { initialEntries: ['/research-notes?tab=companies&m=us'] })
    render(<RouterProvider router={router} />)
    const group = await screen.findByRole('group', { name: '财报新旧' }, { timeout: 40_000 })
    const button = await waitFor(() => {
      const b = [...group.querySelectorAll('button')].find(x => /^财报后未更新\s*1$/.test(x.textContent ?? ''))
      if (!b) throw new Error(group.textContent ?? '')
      return b
    }, { timeout: 40_000 })
    await act(async () => { fireEvent.click(button) })
    expect(router.state.location.search).toContain('er=stale')
    const marks = document.querySelectorAll('.rn-stale')
    expect(marks).toHaveLength(1)
    expect(marks[0].textContent).toMatch(new RegExp(`财报后未更新财报 ${localDay()} · 研究(定价)?日 \\d{4}-\\d{2}-\\d{2}`))
    expect(document.querySelectorAll('a[href*="/research-notes/us/"]').length).toBeGreaterThan(0)
    expect(document.querySelector('.rn-company-rows a[href*="/research-notes/us/MSFT"]')).toBeNull()
    await act(async () => { fireEvent.click(group.querySelector('button')!) })
    expect(router.state.location.search).not.toContain('er=')
  }, 90_000)
})
