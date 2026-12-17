import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import CompanyRatings, { maintainedWithTargetChange, matchCompanyRatings, parseCompanyRatings } from './CompanyRatings'

const recent = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
const row = (symbol: string, over: Record<string, unknown> = {}) => ({ date: recent, symbol, firm: 'Alpha', action: 'main', fromGrade: 'Buy', toGrade: 'Buy', priorTarget: 280, target: 180, ...over })
const snapshot = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1, sourceNote: 'Yahoo', sourceUrl: 'https://finance.yahoo.com/', fetchedAt: `${recent}T22:00:00Z`, asOf: recent, windowDays: 10, currency: 'USD',
  universe: { label: '站内美股公司库', count: 5, failed: 1, failedSymbols: ['FAIL'] }, truncated: false,
  counts: { up: 0, down: 0, init: 0, targetUp: 0, targetDown: 0 },
  // 与真实快照同形：symbols 只含有评级行的代码，不含 EMPTY / NBIS
  symbols: { NVDA: { m: 'us', n: '英伟达' }, NV: { m: 'us', n: 'x' } },
  rows: [
    row('NVDA', { date: '2026-12-09', firm: 'Canaccord', action: 'init', fromGrade: null, priorTarget: null, target: 180 }),
    row('NVDA', { date: '2026-12-14', firm: 'B of A' }),
    row('NVDA', { date: '2026-12-10', firm: 'NoTarget', action: 'up', fromGrade: 'Hold', toGrade: 'Buy', priorTarget: null, target: null }),
    row('NV', { firm: 'Other' }),
  ],
  ...over,
})
function serve(file: unknown, status = 200) {
  const fetchMock = vi.fn(async () => status === 200 ? new Response(JSON.stringify(file), { status, headers: { 'Content-Type': 'application/json' } }) : new Response('x', { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
beforeEach(() => resetDataJsonCache())
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const open = () => fireEvent.click(screen.getByRole('button', { name: '展开查看' }))

describe('CompanyRatings', () => {
  it('折叠时不下载；展开后才读取，按完整 ticker 匹配并按日期从新到旧', async () => {
    const fetchMock = serve(snapshot())
    render(<CompanyRatings market="us" code="NVDA" />)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText(/与本站研究结论、情景价和信号分开/)).toBeTruthy()
    open()
    await screen.findByText(/快照采集于/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = screen.getAllByRole('row').slice(1)
    expect(body).toHaveLength(3) // NV 不串进 NVDA
    expect(within(body[0]).getByText('2026-12-14')).toBeTruthy()
    expect(within(body[0]).getByText('$280.00')).toBeTruthy()
    expect(within(body[0]).getByText('$180.00')).toBeTruthy()
    expect(within(body[0]).getByText('维持评级 · 目标价下调')).toBeTruthy()
    // 空值不作 0
    expect(within(body[1]).getAllByText('—').length).toBe(2)
    expect(screen.queryByText('$0.00')).toBeNull()
    expect(within(body[2]).getByText('首次覆盖')).toBeTruthy()
  })
  it('来源标维持但评级文字有变：标出文字变化，不称维持评级', async () => {
    serve(snapshot({ rows: [row('NVDA', { fromGrade: 'Buy', toGrade: 'Outperform' })] }))
    render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByText(/评级文字有变（来源标维持）/)
    expect(screen.queryByText(/维持评级 · /)).toBeNull()
  })
  it('全库最新评级日不冒充公司快照日', async () => {
    serve(snapshot())
    render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByText(/全库最新评级日/)
    expect(screen.getByText(/不是这家公司的最新评级日/)).toBeTruthy()
  })
  it('币种缺失时不加货币符号', async () => {
    serve(snapshot({ currency: undefined }))
    render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByText('280.00')
    expect(screen.queryByText('$280.00')).toBeNull()
    expect(screen.getByText(/没有可靠地标明币种/)).toBeTruthy()
  })
  it('旧快照没有请求代码：没行的代码只能说窗口内未收录、无法判定是否采集，且不因 symbols 缺失说成「未覆盖」', async () => {
    serve(snapshot())
    render(<CompanyRatings market="ndx" code="NBIS" />)
    open()
    await screen.findByText(/无法判定 NBIS 是否被采集过/)
    expect(screen.queryByText(/没有请求/)).toBeNull()
  })
  it('旧快照里已知失败的代码单列为抓取失败', async () => {
    serve(snapshot())
    render(<CompanyRatings market="us" code="FAIL" />)
    open()
    await screen.findByText(/本次采集 FAIL 失败/)
  })
  it('新快照：请求过但无行 = 窗口内未收录；没请求 = 本次未请求；失败优先', async () => {
    const universe = { label: '站内美股公司库', count: 4, failed: 1, failedSymbols: ['FAIL'], requestedSymbols: ['EMPTY', 'FAIL', 'NV', 'NVDA'] }
    serve(snapshot({ universe }))
    const view = render(<CompanyRatings market="us" code="EMPTY" />)
    open()
    await screen.findByText(/本次已请求 EMPTY，但近 10 天窗口内没有收录/)
    view.rerender(<CompanyRatings market="us" code="ZZZ" />)
    open()
    await screen.findByText(/本次采集没有请求 ZZZ/)
    view.rerender(<CompanyRatings market="us" code="FAIL" />)
    open()
    await screen.findByText(/本次采集 FAIL 失败/)
  })
  it('切换公司不串数据，ndx 可用，非美股库不渲染也不请求', async () => {
    const fetchMock = serve(snapshot())
    const view = render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByText('B of A')
    view.rerender(<CompanyRatings market="ndx" code="NBIS" />)
    expect(screen.queryByText('B of A')).toBeNull()
    expect(screen.getByRole('button', { name: '展开查看' }).getAttribute('aria-expanded')).toBe('false')
    view.rerender(<CompanyRatings market="hk" code="00700" />)
    expect(view.container.innerHTML).toBe('')
    view.rerender(<CompanyRatings market="cn" code="600519" />)
    expect(view.container.innerHTML).toBe('')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('读取失败可重试', async () => {
    const fetchMock = serve(null, 500)
    render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByRole('alert')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(snapshot()), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByText('B of A')).toBeTruthy())
    expect(fetchMock).toHaveBeenCalled()
  })
  it('超过 5 条时可展开全部，按钮带 aria-expanded', async () => {
    serve(snapshot({ rows: Array.from({ length: 7 }, (_, i) => row('NVDA', { date: `2026-12-0${i + 1}`, firm: `F${i}` })) }))
    render(<CompanyRatings market="us" code="NVDA" />)
    open()
    await screen.findByText(/快照采集于/)
    expect(screen.getAllByRole('row')).toHaveLength(6)
    const more = screen.getByRole('button', { name: '显示全部 7 条' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(screen.getAllByRole('row')).toHaveLength(8)
  })
})

describe('识别与匹配', () => {
  it('只有档位不变且前后目标价都有值才算维持改目标价', () => {
    const base = { date: 'd', symbol: 'X', firm: 'f', action: 'main' as const, fromGrade: 'Buy', toGrade: 'Buy', priorTarget: 100, target: 120 }
    expect(maintainedWithTargetChange(base)).toBe('up')
    expect(maintainedWithTargetChange({ ...base, target: 80 })).toBe('down')
    expect(maintainedWithTargetChange({ ...base, priorTarget: null })).toBeNull()
    expect(maintainedWithTargetChange({ ...base, target: 100 })).toBeNull()
    expect(maintainedWithTargetChange({ ...base, action: 'up', fromGrade: 'Hold' })).toBeNull()
    expect(maintainedWithTargetChange({ ...base, action: 'other' })).toBe('up')
    // 评级文字变了，哪怕来源标维持，也不能称档位没变
    expect(maintainedWithTargetChange({ ...base, toGrade: 'Outperform' })).toBeNull()
    expect(maintainedWithTargetChange({ ...base, action: 'other', fromGrade: null })).toBeNull()
  })
  it('BF.B 与 BF 不互相匹配', () => {
    const data = parseCompanyRatings(snapshot({ symbols: { 'BF.B': { m: 'us', n: 'x' } }, rows: [row('BF.B')] }))
    expect(matchCompanyRatings(data, 'BF').coverage).toBe('unknown')
    expect(matchCompanyRatings(data, 'BF.B').coverage).toBe('rows')
  })
})

describe('旧形状快照夹具（稳定，不读正式数据）', () => {
  it('旧形状：有币种、无 requestedSymbols；有行匹配、失败单列、其余只能判 unknown', () => {
    const data = parseCompanyRatings(snapshot())
    expect(data.currency).toBe('USD')
    expect(data.requested).toBeNull()
    const hit = matchCompanyRatings(data, 'NVDA')
    expect(hit.coverage).toBe('rows')
    expect(hit.rows.every(r => r.symbol === 'NVDA')).toBe(true)
    expect(hit.rows.some(r => maintainedWithTargetChange(r) !== null)).toBe(true)
    expect(matchCompanyRatings(data, 'FAIL').coverage).toBe('fetch-failed')
    expect(matchCompanyRatings(data, 'NOPE').coverage).toBe('unknown')
  })
  it('新形状：requestedSymbols 让「请求过」与「没请求」可分', () => {
    const data = parseCompanyRatings(snapshot({ universe: { label: 'x', count: 2, failed: 0, failedSymbols: [], requestedSymbols: ['EMPTY', 'NVDA'] } }))
    expect(matchCompanyRatings(data, 'EMPTY').coverage).toBe('window-empty')
    expect(matchCompanyRatings(data, 'NOPE').coverage).toBe('not-requested')
  })
})
