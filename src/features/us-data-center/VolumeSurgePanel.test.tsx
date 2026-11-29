import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { parseVolumeSurge, scanStaleness } from './scanData'
import VolumeSurgePanel from './VolumeSurgePanel'

const row = (symbol: string, extra: Record<string, unknown> = {}) => ({
  symbol, name: `${symbol} Inc.`, market: null, code: null, close: 20, change1d: 1, change5d: 2,
  volume: 5_000_000, avgVolume20: 1_000_000, volumeRatio: 5, marketCap: 2_000_000_000, ...extra,
})

const surgeFixture = {
  schemaVersion: 1, asOf: '2026-11-27', generatedAt: '2026-11-27T22:31:00.000Z', source: 'Yahoo Finance',
  thresholds: { volumeRatio: 3, move1d: 8, move5d: 20, minPrice: 2, minVolume: 100_000, avgWindow: 20, limit: 40 },
  universe: { spx: 503, ndx: 101, ndxAsOf: '2026-11-27', library: 582, screener: 189, total: 771, scanned: 768 },
  lists: {
    volume: [row('DV', { volumeRatio: 8.21, change1d: 0.15 }), row('BRK-B', { name: '伯克希尔', market: 'us', code: 'BRK.B', volumeRatio: 3.1 })],
    move1d: [row('XP', { change1d: 18.07, volumeRatio: 2.19, marketCap: null })],
    move5d: [],
  },
  issues: ['3 只股票当日无成交或历史不足 21 个交易日，未参与计算'],
}

const response = (payload: unknown, status = 200): Response => ({ ok: status >= 200 && status < 300, status, json: async () => payload }) as Response
// 周五收盘后、周一收盘前：最近应落地的美股交易日是 2026-11-27
const FRESH_NOW = new Date('2026-11-29T15:00:00Z')

beforeEach(() => {
  resetDataJsonCache()
  vi.stubGlobal('fetch', vi.fn(async () => response(surgeFixture)))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPanel = (now = FRESH_NOW) => render(<MemoryRouter><VolumeSurgePanel now={now} /></MemoryRouter>)

describe('成交量激增 / 急速涨跌', () => {
  it('读站内静态文件，列出放量股并链到公司页或个股查询', async () => {
    renderPanel()
    expect(await screen.findByRole('link', { name: 'DV' })).toHaveProperty('href', 'http://localhost/research-notes?tab=lookup&s=DV')
    expect(screen.getByRole('link', { name: 'BRK-B' })).toHaveProperty('href', 'http://localhost/research-notes/us/BRK.B')
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('data/us-volume-surge.json')
    const table = screen.getByRole('table')
    expect(within(table).getByText('8.21 倍')).toBeTruthy()
    expect(within(table).getByText('公司库')).toBeTruthy()
    expect(screen.getByText(/交易日：2026-11-27（纽约）/)).toBeTruthy()
    expect(screen.getByText(/去重后共 771 只，有效计算 768 只/)).toBeTruthy()
    expect(screen.getByText('数据：Yahoo Finance 日线与公开筛选器 · 收盘后更新 · 不构成买卖建议')).toBeTruthy()
    expect(screen.queryByText('数据已过期')).toBeNull()
  })

  it('切换榜单：单日急涨跌有数据，五日为空时给出空状态', async () => {
    renderPanel()
    await screen.findByRole('link', { name: 'DV' })
    fireEvent.click(screen.getByRole('button', { name: '单日涨跌 ≥ 8%（1）' }))
    expect(screen.getByRole('link', { name: 'XP' })).toBeTruthy()
    expect(screen.getByText('+18.07%')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'DV' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '五日涨跌 ≥ 20%（0）' }))
    expect(screen.getByText('最近五个交易日没有涨跌达到门槛的股票')).toBeTruthy()
  })

  it('落后超过 3 个美股交易日显示「数据已过期」，落后 1 天只提示尚未落盘', async () => {
    renderPanel(new Date('2026-12-05T01:00:00Z'))
    expect(await screen.findByText('数据已过期')).toBeTruthy()
    expect(screen.getByText(/落后 5 个交易日/)).toBeTruthy()
    cleanup()
    renderPanel(new Date('2026-12-01T01:00:00Z'))
    expect(await screen.findByText(/2026-11-30 收盘后的扫描尚未落盘/)).toBeTruthy()
    expect(screen.queryByText('数据已过期')).toBeNull()
  })

  it('读取失败显示错误并可重试；文件缺失（回退成网页）给出白话原因', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') } }) as unknown as Response)
    renderPanel()
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    expect(screen.getByText(/收盘后扫描文件还没有生成/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByRole('link', { name: 'DV' })).toBeTruthy()
  })
})

describe('scanData', () => {
  it('parseVolumeSurge 拒绝结构不符的文件', () => {
    expect(() => parseVolumeSurge({ ...surgeFixture, asOf: '11/27' })).toThrow('数据格式异常')
    expect(() => parseVolumeSurge({ ...surgeFixture, lists: { volume: [{ symbol: 'X' }], move1d: [], move5d: [] } })).toThrow('数据格式异常')
    expect(parseVolumeSurge(surgeFixture).lists.volume[1].code).toBe('BRK.B')
  })

  it('scanStaleness 按美股交易日计滞后（感恩节休市不计）', () => {
    expect(scanStaleness('2026-11-25', new Date('2026-11-28T15:00:00Z'))).toEqual({ expected: '2026-11-27', lag: 1, stale: false })
    expect(scanStaleness('2026-11-20', new Date('2026-11-28T15:00:00Z'))).toEqual({ expected: '2026-11-27', lag: 4, stale: true })
    // 纽约 17:00 还没到「应已落地」时刻（19:00），当天提前落盘的扫描不算超前也不算落后
    expect(scanStaleness('2026-11-27', new Date('2026-11-27T22:00:00Z'))).toEqual({ expected: '2026-11-25', lag: 0, stale: false })
  })
})
