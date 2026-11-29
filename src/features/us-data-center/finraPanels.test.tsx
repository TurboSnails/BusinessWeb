import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import DarkPoolPanel from './DarkPoolPanel'
import ShortVolumePanel from './ShortVolumePanel'
import {
  atsLag, parseAtsWeekly, parseShortVolume, searchRows, shortVolumeLag, topAtsRows, topShortRows, weekdaysBetween, weekRange,
  type AtsRow, type ShortVolumeRow,
} from './finraData'

const committed = (name: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/data', name), 'utf8'))

const universe = { description: '测试范围', counts: { total: 3, sp500: 3, ndx: 1, library: 3 }, covered: 3, missingToday: 0 }
const shortRow = (symbol: string, ratio: number, change: number | null, totalVolume = 1_000_000, name?: string): ShortVolumeRow => ({
  symbol, name, ratio, avg5: ratio, avg20: change === null ? null : ratio - change, change, shortVolume: totalVolume * ratio / 100, totalVolume, days: 20, history: [40, ratio],
})
const shortDoc = (asOf = '2026-11-27') => ({
  schemaVersion: 1, asOf, dates: ['2026-11-25', asOf], source: 'FINRA', sourceUrl: 'https://www.finra.org/x', fileUrl: 'https://cdn.finra.org/x.txt',
  fetchedAt: '2026-11-28T00:00:00Z', method: '口径说明', universe,
  rows: [shortRow('AAPL', 48.8, -2.1, 9_900_000, '苹果'), shortRow('THIN', 90, 40, 1_000), shortRow('NVDA', 61.2, 8.4, 20_000_000, '英伟达')],
})
const atsRow = (symbol: string, week: string, atsShares: number, share: number | null, change: number | null, name?: string): AtsRow => ({
  symbol, name, tier: 'T1', week, atsShares, atsTrades: 1000, avgTradeSize: Math.round(atsShares / 1000), totalVolume: share === null ? null : atsShares / share * 100,
  share, prevWeek: '2026-10-26', prevShare: share === null || change === null ? null : share - change, change, history: [null, share],
})
const atsDoc = (latestWeek = '2026-11-02') => ({
  schemaVersion: 1, latestWeek, weeks: ['2026-10-26', latestWeek], source: 'FINRA', sourceUrl: 'https://otctransparency.finra.org/x', apiUrl: 'x',
  volumeSource: 'Yahoo', fetchedAt: '2026-11-29T00:00:00Z', method: '口径说明', universe,
  rows: [atsRow('AAPL', latestWeek, 62_000_000, 18.5, 4.1, '苹果'), atsRow('TSM', '2026-10-19', 90_000_000, 24, -0.4, '台积电'), atsRow('KO', latestWeek, 25_000_000, 21.8, null)],
})

describe('FINRA 数据：校验、过期、榜单与查询', () => {
  it('提交的两份数据文件能通过页面校验', () => {
    const short = parseShortVolume(committed('finra-short-volume.json'))
    expect(short.rows.length).toBeGreaterThan(400)
    expect(short.dates.at(-1)).toBe(short.asOf)
    const ats = parseAtsWeekly(committed('finra-ats-weekly.json'))
    expect(ats.rows.length).toBeGreaterThan(400)
    expect(ats.weeks.at(-1)).toBe(ats.latestWeek)
  })

  it('结构不符时报格式异常', () => {
    expect(() => parseShortVolume({ asOf: '2026-11-27' })).toThrow('数据格式异常')
    expect(() => parseAtsWeekly({ ...atsDoc(), latestWeek: '11/02' })).toThrow('数据格式异常')
  })

  it('做空比例超过 2 个工作日没更新算过期；暗池最新一周超过 38 天算过期', () => {
    expect(weekdaysBetween('2026-11-27', '2026-12-01')).toBe(2)
    expect(shortVolumeLag('2026-11-27', new Date('2026-12-01T20:00:00Z'))).toBeNull()
    expect(shortVolumeLag('2026-11-27', new Date('2026-12-02T20:00:00Z'))).toBe(3)
    expect(atsLag('2026-11-02', new Date('2026-11-29T12:00:00Z'))).toBeNull()
    expect(atsLag('2026-11-02', new Date('2026-12-12T12:00:00Z'))).toBe(40)
    expect(weekRange('2026-11-02')).toBe('11-02 至 11-06')
  })

  it('做空榜单剔除成交稀少的股票；升幅榜按较 20 日排序', () => {
    const rows = shortDoc().rows
    expect(topShortRows(rows, 'ratio').map(row => row.symbol)).toEqual(['NVDA', 'AAPL'])
    expect(topShortRows(rows, 'rise').map(row => row.symbol)).toEqual(['NVDA', 'AAPL'])
  })

  it('暗池榜单只比较最新一周；占比、升幅榜要求有对应数值', () => {
    const data = atsDoc()
    expect(topAtsRows(data, 'volume').map(row => row.symbol)).toEqual(['AAPL', 'KO'])
    expect(topAtsRows(data, 'share').map(row => row.symbol)).toEqual(['KO', 'AAPL'])
    expect(topAtsRows(data, 'rise').map(row => row.symbol)).toEqual(['AAPL'])
  })

  it('查询：代码精确优先、前缀其次、中文名包含；类别股写法统一', () => {
    const rows = [{ symbol: 'BRK.B', name: '伯克希尔' }, { symbol: 'AA' }, { symbol: 'AAPL', name: '苹果' }, { symbol: 'A', name: '安捷伦' }]
    expect(searchRows(rows, 'aa').map(row => row.symbol)).toEqual(['AA', 'AAPL'])
    expect(searchRows(rows, 'brk/b').map(row => row.symbol)).toEqual(['BRK.B'])
    expect(searchRows(rows, '苹果').map(row => row.symbol)).toEqual(['AAPL'])
    expect(searchRows(rows, '  ')).toEqual([])
  })
})

describe('FINRA 页签渲染', () => {
  let payloads: Record<string, unknown>
  beforeEach(() => {
    resetDataJsonCache()
    payloads = {}
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-29T15:00:00Z'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const name = String(url).split('/data/')[1]
      return name in payloads ? new Response(JSON.stringify(payloads[name])) : new Response('missing', { status: 404 })
    }))
  })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })
  const renderPanel = (panel: JSX.Element) => render(<MemoryRouter>{panel}</MemoryRouter>)

  it('做空比例：说明文字、榜单、查询卡片与页脚', async () => {
    payloads['finra-short-volume.json'] = shortDoc()
    renderPanel(<ShortVolumePanel />)
    expect(screen.getByText(/这是当天卖空成交占比，包含做市商对冲，不等于空头持仓（空头持仓每半月公布）/)).toBeTruthy()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('row').slice(1).map(row => within(row).getByRole('link').textContent)).toEqual(['NVDA', 'AAPL'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '苹果' } })
    fireEvent.click(screen.getByRole('button', { name: /AAPL/ }))
    expect(screen.getByText('当天做空比例')).toBeTruthy()
    expect(screen.getByText('百分点，当天 − 20 日均值')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '较 20 日升幅最大' }))
    expect(screen.getByText('数据：FINRA · 不构成买卖建议')).toBeTruthy()
    expect(screen.queryByText(/自动更新可能中断/)).toBeNull()
  })

  it('做空比例：数据过期时提示，文件缺失时显示错误与重试', async () => {
    payloads['finra-short-volume.json'] = shortDoc('2026-11-20')
    renderPanel(<ShortVolumePanel />)
    expect(await screen.findByText(/数据停在 2026-11-20，已落后约 5 个工作日/)).toBeTruthy()
    cleanup()
    resetDataJsonCache()
    delete payloads['finra-short-volume.json']
    renderPanel(<ShortVolumePanel />)
    expect(await screen.findByText('做空比例数据还没有生成，请稍后再来。')).toBeTruthy()
    expect(screen.getByRole('button', { name: /重试/ })).toBeTruthy()
  })

  it('暗池：醒目延迟提示、同周榜单、二档股票只在查询里出现', async () => {
    payloads['finra-ats-weekly.json'] = atsDoc()
    renderPanel(<DarkPoolPanel />)
    expect(screen.getByText('FINRA 暗池周度数据，延迟约 2–4 周，不是实时大单。')).toBeTruthy()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('row').slice(1).map(row => within(row).getByRole('link').textContent)).toEqual(['AAPL', 'KO'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'TSM' } })
    expect(screen.getByText(/数据周：10-19 至 10-23/)).toBeTruthy()
    expect(screen.getByText('数据：FINRA · 不构成买卖建议')).toBeTruthy()
  })

  it('暗池：最新一周过旧时提示可能中断', async () => {
    payloads['finra-ats-weekly.json'] = atsDoc('2026-10-12')
    renderPanel(<DarkPoolPanel />)
    expect(await screen.findByText(/最新一周停在 2026-10-12（48 天前）/)).toBeTruthy()
  })
})
