import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ThsHk from './ThsHk'
import { hkFixture } from '../../features/ths-hk/fixtures'
import { ahFxLine, asThsHk, hkdYi, sumLast } from '../../features/ths-hk/model'

const renderPage = () => render(<MemoryRouter initialEntries={['/ths-mood/hk']}><ThsHk /></MemoryRouter>)
const table = (name: string) => within(screen.getByRole('region', { name })).getByRole('table')
const stub = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body })))
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('港股通与AH 页', () => {
  it('四块数据各带日期、口径说明、表格与页签', async () => {
    stub(hkFixture()); renderPage()
    expect(await screen.findByRole('region', { name: 'AH 股溢价列表' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '港股通与AH' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByText(/与同花顺官方无关/)).toBeTruthy()
    expect(screen.getByText('+22.04 亿')).toBeTruthy()
    expect(screen.getByText('当日该通道休市')).toBeTruthy()
    expect(screen.getByRole('img', { name: '南向资金每日净买入' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '恒生 AH 股溢价指数走势' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '港股全市场卖空占比走势' })).toBeTruthy()
    expect(screen.getByText(/港元兑人民币 0\.8556（2026-11-17，中间价）/)).toBeTruthy()
    expect(screen.getByText(/港股 T\+2 交收/)).toBeTruthy()
    expect(screen.getByText(/分位 ≥ 80 记「较高」/)).toBeTruthy()
    expect(screen.getByText('港股通机会（新纳入 / 预期纳入）')).toBeTruthy()
    expect(screen.getByRole('link', { name: '股市热力图' }).getAttribute('href')).toBe('/pulse')
    // AH 表：60 行 + 表头；停牌缺值显示「—」并排在最后
    const ah = table('AH 股溢价列表')
    const rows = within(ah).getAllByRole('row')
    expect(rows.length).toBe(61)
    expect(within(rows[1]).getByText('+60.00%').className).toContain('mm-up')
    expect(within(rows[60]).getAllByText('—').length).toBeGreaterThan(0)
    // 卖空标签与样本不足
    const short = table('港股卖空比例排行')
    expect(within(short).getByText('较高')).toBeTruthy()
    expect(within(short).getByText('样本不足')).toBeTruthy()
    // 持股比例变化
    const down = table('港股通持股比例减少排行')
    expect(within(down).getByText('−0.800 pp').className).toContain('mm-down')
    fireEvent.click(within(screen.getByRole('group', { name: 'AH 溢价指数范围' })).getByText('近 3 年'))
    fireEvent.click(within(screen.getByRole('group', { name: '南向历史范围' })).getByText('20 日'))
    expect(screen.getByRole('img', { name: '南向资金每日净买入' })).toBeTruthy()
  })
  it('顶部卡片：内地钱买卖港股由数据算出', async () => {
    stub(hkFixture()); renderPage()
    const card = await screen.findByTestId('ths-hk-summary')
    expect(card.textContent).toContain('11 月 17 日内地买卖净买入 22.04 亿港元')
    expect(card.textContent).toContain('卖空占港股成交额20.06%')
    expect(card.textContent).toContain('持股比例增加最多港股1')
  })
  it('区分持股没有增加和没有拿到数据', async () => {
    const x = hkFixture()
    x.holdings!.ratioUp = []
    stub(x); renderPage()
    expect((await screen.findByTestId('ths-hk-summary')).textContent).toContain('当天没有股票的持股比例上升')
    cleanup()
    x.holdings = null
    stub(x); renderPage()
    expect((await screen.findByTestId('ths-hk-summary')).textContent).toContain('当天持股数据还没拿到')
  })
  it('四块都没有时卡片写还没有数据；加载失败时不出结论', async () => {
    const x = hkFixture(); x.south = null; x.short = null; x.ah = null
    stub(x); renderPage()
    expect((await screen.findByTestId('ths-hk-summary')).textContent).toContain('内地买卖算不出来')
    cleanup()
    stub(null); renderPage()
    await screen.findByRole('alert')
    expect(screen.queryByTestId('ths-hk-summary')).toBeNull()
  })
  it('某一块为空时其余照常显示', async () => {
    const x = hkFixture(); x.short = null; x.ah = null
    stub(x); renderPage()
    expect(await screen.findByText('港股卖空暂缺')).toBeTruthy()
    expect(screen.getByText('AH 溢价暂缺')).toBeTruthy()
    expect(table('港股通持股市值排行')).toBeTruthy()
  })
  it.each([null, '<!doctype html><html></html>', { version: 1 }])('空文件或 200 HTML 回退显示 LoadError (%j)', async body => {
    stub(body); renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
  it('404、JSON 解析异常和网络错误显示 LoadError 与重试', async () => {
    for (const fetcher of [async () => ({ ok: false, status: 404 }), async () => ({ ok: true, json: async () => { throw new SyntaxError('HTML') } }), async () => { throw new Error('offline') }]) {
      vi.stubGlobal('fetch', vi.fn(fetcher)); renderPage()
      expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
      expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
      cleanup()
    }
  })
  it('卸载时只放弃等待：共享请求不取消，重新进入页面复用同一请求', () => {
    const fetcher = vi.fn((_url: string, _init: RequestInit) => new Promise(() => {}))
    vi.stubGlobal('fetch', fetcher)
    const page = renderPage(); page.unmount()
    expect(fetcher.mock.calls[0][1].signal?.aborted).toBe(false)
    renderPage()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('失败 → 重试 → 成功', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1
      if (calls === 1) return { ok: false, status: 500, json: async () => ({}) }
      return { ok: true, status: 200, json: async () => hkFixture() }
    }))
    renderPage()
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(await screen.findByRole('region', { name: 'AH 股溢价列表' })).toBeTruthy()
    expect(calls).toBe(2)
  })
})

describe('港股通与AH 运行时模型', () => {
  it('完整数据通过；嵌套字段、日期、排序、重复、来源和非有限数校验', () => {
    expect(asThsHk(hkFixture())).not.toBeNull()
    for (const mutate of [
      (x: any) => { x.south.history[0].date = '2026-02-30' },
      (x: any) => { x.south.history.reverse() },
      (x: any) => { x.south.history.at(-1).net = null },
      (x: any) => { x.south.top10.sh.pop() },
      (x: any) => { x.south.top10.sh[0].net = '1' },
      (x: any) => { x.ah.fx.date = '2026-11-16' },
      (x: any) => { x.ah.fx.date = '2026-11-18'; x.ah.fx.match = 'prior-session' },
      (x: any) => { x.ah.rows[1].hCode = x.ah.rows[0].hCode },
      (x: any) => { x.ah.rows[0].premium = Infinity },
      (x: any) => { x.ah.index.history.at(-1).date = '2026-11-18' },
      (x: any) => { x.holdings.ratioUp[0].ratioChg = -1 },
      (x: any) => { x.short.top.reverse() },
      (x: any) => { x.short.top[0].label = '偏高' },
      (x: any) => { x.short.history.at(-1).date = '2026-11-16' },
      (x: any) => { x.sources[0].url = 'javascript:alert(1)' },
      (x: any) => { x.south = null; x.ah = null; x.holdings = null; x.short = null },
    ]) { const x = hkFixture(); mutate(x); expect(asThsHk(x)).toBeNull() }
  })
  it('AH 汇率：读 fx.json 的写明来源；上一期中间价只在标了 prior-session 时接受，并说明原因', () => {
    const x = hkFixture()
    x.ah!.fx = { date: '2026-11-14', rate: 0.8556, source: 'cfets-ccpr', table: 'fx.json', match: 'prior-session', stale: true }
    expect(asThsHk(x)).not.toBeNull()
    expect(ahFxLine(x.ah!.fx)).toBe('港元兑人民币 0.8556（2026-11-14，人民币汇率中间价（站内汇率表））；汇率表尚未刷新到行情日，暂用上一期中间价')
    expect(ahFxLine({ date: '2026-11-14', rate: 0.8556, source: 'cfets-ccpr', table: 'fx.json', match: 'prior-session' })).toMatch(/内地休市无中间价，取上一期$/)
    expect(ahFxLine({ date: '2026-11-17', rate: 0.85656, source: 'eastmoney', table: null, match: 'exact' })).toBe('港元兑人民币 0.8566（2026-11-17，东方财富（汇率表缺失时兜底））')
  })
  it('仓库里的真实数据文件能通过解析（汇率来源 chinamoney 曾被来源白名单拒掉，2026-12-01 起页面打不开）', async () => {
    const { readFileSync } = await import('node:fs')
    const { unwrapDataset } = await import('../../utils/datasetEnvelope')
    const raw = JSON.parse(readFileSync(`${process.cwd()}/public/data/ths-tab-hk.json`, 'utf8'))
    expect(asThsHk(unwrapDataset(raw).data)).not.toBeNull()
  })

  it('累计净买入：天数不足或有缺值时不给结果', () => {
    // 夹具是旧文件（百万港元），读入后换成港元原值
    const h = asThsHk(hkFixture())!.south!.history
    expect(sumLast(h, 3)).toBe(310370000)
    expect(sumLast(h, 4)).toBeNull()
    expect(sumLast([{ ...h[0], net: null }, h[1]], 2)).toBeNull()
    expect(hkdYi(-4226.73e6)).toBe('−42.27 亿')
  })
  it('南向历史单位：schemaVersion 2 起是港元原值，不再换算', () => {
    const legacy = hkFixture()
    const last = legacy.south!.history.at(-1)!
    const current = { ...legacy, schemaVersion: 2, south: { ...legacy.south!, history: legacy.south!.history.map(d => ({ ...d, net: d.net === null ? null : Math.round(d.net * 1e6) })) } }
    expect(asThsHk(current)!.south!.history.at(-1)!.net).toBe(Math.round(last.net! * 1e6))
    expect(asThsHk(legacy)!.south!.history.at(-1)!.net).toBe(Math.round(last.net! * 1e6))
  })
})
