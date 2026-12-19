// 取数面回归（design 第 1.1 节、第 6 节实操 3）：工作台升级只用已取到的 K 线计算，不增加任何上游请求。
// StockLookup 是共享入口——美股数据中心「个股」页签（/invest/us-data?tab=stock）与公司研究的旧直链
// （/research-notes?tab=lookup，src/pages/ResearchNotes.tsx 直接加载 StockLookup）都走它，新功能在两处同样生效，
// 所以两条路由都要覆盖：旧直链、手机全屏、带 cmp 的网址（比较开关关闭时只提示、不取比较数据）。
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { COMPARE_PENDING_NOTE } from '../../chart-kernel'
import StockLookup from '../StockLookup'
import { createDemoApi } from '../panels/demoApi'
import type { StockLookupApi } from '../types'
import { CHART_SETTINGS_KEY } from './settings'

vi.mock('lightweight-charts', async () => (await import('./__fixtures__/lwMock')).default)

type Call = { method: string; args: unknown[] }

/** 每个接口方法都记一笔，方法名 + 参数（去掉 AbortSignal）就是这个页面对 /api/grid-market 的请求种类与参数 */
function recordingApi(): { api: StockLookupApi; calls: Call[] } {
  const base = createDemoApi()
  const calls: Call[] = []
  const api = Object.fromEntries(Object.entries(base).map(([method, fn]) => [
    method,
    (...args: unknown[]) => {
      calls.push({ method, args: args.filter(a => !(a instanceof AbortSignal)) })
      return (fn as (...a: unknown[]) => unknown)(...args)
    },
  ])) as unknown as StockLookupApi
  return { api, calls }
}

const summary = (calls: Call[]) => calls.map(c => `${c.method}(${JSON.stringify(c.args)})`).sort()

async function open(path: string) {
  const { api, calls } = recordingApi()
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/research-notes" element={<StockLookup api={api} />} />
        <Route path="/invest/us-data" element={<StockLookup api={api} />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByTestId('chart-workbench', undefined, { timeout: 3000 })
  await waitFor(() => expect(screen.getByTestId('chart-readout')).toBeTruthy(), { timeout: 3000 })
  // 让各面板的首轮请求都发完
  await act(async () => { await new Promise(r => setTimeout(r, 50)) })
  return { view, calls }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.removeItem(CHART_SETTINGS_KEY)
})

describe('取数面不变：共享入口 StockLookup', () => {
  it('旧直链 /research-notes?tab=lookup 与美股数据中心 tab=stock 的请求种类、次数与参数相同', async () => {
    const legacy = await open('/research-notes?tab=lookup&s=MRVL')
    const legacySummary = summary(legacy.calls)
    legacy.view.unmount()
    const center = await open('/invest/us-data?tab=stock&s=MRVL')
    expect(summary(center.calls)).toEqual(legacySummary)
    expect(center.calls.filter(c => c.method === 'bars').map(c => c.args)).toEqual([['MRVL', '1d', undefined]])
  })

  it('带 cmp=SPY 与新参数的网址：不请求 SPY，只提示未开放；请求与不带参数时完全相同', async () => {
    const plain = await open('/research-notes?tab=lookup&s=MRVL')
    const plainSummary = summary(plain.calls)
    plain.view.unmount()
    for (const path of [
      '/research-notes?tab=lookup&s=MRVL&cmp=SPY&ind=ma:5,20~boll~rsi:6&log=1&range=1y',
      '/invest/us-data?tab=stock&s=MRVL&cmp=SPY,QQQ',
    ]) {
      const r = await open(path)
      expect(summary(r.calls), path).toEqual(plainSummary)
      expect(r.calls.some(c => JSON.stringify(c.args).includes('SPY'))).toBe(false)
      expect(screen.getByText(COMPARE_PENDING_NOTE)).toBeTruthy()
      r.view.unmount()
    }
  })

  it('切换指标、对数、区间、手机全屏都不发新请求', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined,
    }))
    const r = await open('/research-notes?tab=lookup&s=MRVL')
    const before = r.calls.length
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '全屏' })) })
    expect(screen.getByTestId('chart-workbench').className).toContain('is-fullscreen')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '指标' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ RSI/ })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^\+ BOLL/ })) })
    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: '对数坐标' })) })
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '1年' })) })
    await act(async () => { fireEvent.keyDown(document, { key: 'Escape' }) })
    await act(async () => { await new Promise(r2 => setTimeout(r2, 30)) })
    expect(r.calls.length).toBe(before)
  })
})
