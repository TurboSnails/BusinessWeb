import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import DailyAnalysisLegacy from './DailyAnalysisLegacy'
import { review } from '../features/pulse/fixtures'

const heatmap = vi.fn(() => null)
vi.mock('../components/pulse/HeatmapSection', () => ({ default: () => heatmap() }))
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })

it('历史旧版继续加载原来的手工记录并保留编辑、导出和云同步入口', async () => {
  vi.stubGlobal('fetch', vi.fn())
  const original = JSON.stringify([review('2026-09-30', { ztCount: 99 })])
  localStorage.setItem('pulse_daily_reviews', original)
  render(<MemoryRouter><DailyAnalysisLegacy /></MemoryRouter>)
  expect(await screen.findByText('99')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: '编辑' }).length).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: /导出/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /云端设置/ })).toBeTruthy()
  expect(screen.getByRole('link', { name: '打开每日分析新版' }).getAttribute('href')).toBe('/daily-analysis')
  expect(localStorage.getItem('pulse_daily_reviews')).toBe(original)
})

it('实时行情已停用：明确提示改用新版，不发任何行情请求（含公共 CORS 代理），也不挂载热力图', async () => {
  const f = vi.fn()
  vi.stubGlobal('fetch', f)
  render(<MemoryRouter><DailyAnalysisLegacy /></MemoryRouter>)
  expect(screen.getByText(/历史旧版的实时行情已停用，请用每日分析新版/)).toBeTruthy()
  await new Promise(r => setTimeout(r, 50))
  expect(f).not.toHaveBeenCalled()
  expect(heatmap).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /刷新/ })).toBeNull()
})
