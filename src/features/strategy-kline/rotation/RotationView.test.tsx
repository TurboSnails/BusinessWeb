import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import KlinePanel from '../KlinePanel'
import { KlineEntry } from '../KlineEntry'
import { cellsTrack, cnyBars, lanesTrack, readingsRotationTrack } from './fixtures'
import { dayMs, lanesOf, overview, periodEndMs, sortPeriods } from './model'
import type { StrategyTrack } from '../types'

vi.mock('lightweight-charts', async () => (await import('../fakeLib')).fakeLib)
const api = vi.hoisted(() => ({ track: vi.fn(), bars: vi.fn() }))
vi.mock('../trackLoader', async importActual => ({ ...(await importActual<typeof import('../trackLoader')>()), loadKlineTrack: api.track, loadKlineBars: api.bars }))

const show = (t: StrategyTrack): ReturnType<typeof render> => {
  api.track.mockResolvedValue(t)
  return render(<KlinePanel rankId="fx" entries={[{ entryId: t.entryId, label: '夹具', view: 'rotation', summary: t.summary }]} entryId={t.entryId} onEntry={() => undefined} />)
}

beforeEach(() => { api.track.mockReset(); api.bars.mockReset().mockResolvedValue(cnyBars()) })
afterEach(cleanup)

describe('RotationView · 整期色带（标的多）', () => {
  it('背景行情、色带、净值、明细、持仓表齐全；默认选最新一期；表格最新在上', async () => {
    show(cellsTrack())
    expect(await screen.findByTestId('kline-rotation')).toBeTruthy()
    await waitFor(() => expect(api.bars).toHaveBeenCalledTimes(1))
    expect(api.bars).toHaveBeenCalledWith('cb-index', expect.anything())
    expect(await screen.findByTestId('rot-backdrop')).toBeTruthy()
    expect(screen.getByTestId('rot-band').getAttribute('data-mode')).toBe('cells')
    expect(screen.getByTestId('rot-band').getAttribute('data-redup')).toBe('true') // CNY 红涨
    expect(screen.getByTestId('kline-nav')).toBeTruthy()
    const rows = within(screen.getByTestId('rot-periods')).getAllByRole('row')
    expect(rows[1].textContent).toContain('2022-04-25'.slice(0, 4)) // 最新期在表头下第一行
    expect(screen.getByTestId('rot-period-29').getAttribute('data-selected')).toBe('true')
    expect(screen.getByTestId('rot-detail').textContent).toContain('20 个标的，权重合计 100%')
    expect(screen.getByTestId('rot-picks').querySelectorAll('tbody tr')).toHaveLength(20)
    // 24 期先显示，更早的折叠
    expect(screen.getByTestId('rot-show-all').textContent).toContain('6 期')
  })

  it('点选期次：明细换成该期的 picks、why、当期 ret 与 benchRet、换手', async () => {
    show(cellsTrack())
    await screen.findByTestId('rot-periods')
    fireEvent.click(screen.getByTestId('rot-show-all'))
    fireEvent.click(screen.getByRole('button', { name: /选中 2020-01-01 这一期/ }))
    expect(screen.getByTestId('rot-period-0').getAttribute('data-selected')).toBe('true')
    expect(screen.getByTestId('rot-ret-0').textContent).toBe('-2.0%')
    expect(screen.getByTestId('rot-benchret-0').textContent).toBe('+0.5%')
    expect(screen.getByTestId('rot-turnover-0').textContent).toBe('60%')
    const line = screen.getByTestId('rot-detail-line').textContent!
    expect(line).toContain('当期收益 -2.0%')
    expect(line).toContain('中证转债指数 +0.5%')
    expect(screen.getByTestId('rot-picks').textContent).toContain('第1名；双低100')
    expect(screen.getByRole('button', { name: '上一期' }).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '下一期' }))
    expect(screen.getByTestId('rot-period-1').getAttribute('data-selected')).toBe('true')
  })

  it('选中的期次在折叠部分里也看得见', async () => {
    show(cellsTrack())
    await screen.findByTestId('rot-periods')
    fireEvent.click(screen.getByTestId('rot-show-all'))
    expect(screen.queryByTestId('rot-show-all')).toBeNull()
    expect(within(screen.getByTestId('rot-periods')).getAllByRole('row')).toHaveLength(31)
  })

  it('背景行情读取失败：持仓色带和表照常，给出非阻断提示', async () => {
    api.bars.mockRejectedValue(new Error('x'))
    show(cellsTrack())
    expect(await screen.findByTestId('kline-bars-error')).toBeTruthy()
    expect(screen.getByTestId('rot-band')).toBeTruthy()
    expect(screen.queryByTestId('rot-backdrop')).toBeNull()
    expect(screen.getByTestId('kline-bars-error').textContent).toContain('持仓色带和持仓表照常可看')
  })
})

describe('RotationView · 泳道（标的少）与月度日期', () => {
  it('没有 series 不请求行情，标的各一条泳道，月度日期 YYYY-MM 能画', async () => {
    show(lanesTrack())
    expect(await screen.findByTestId('rot-band')).toBeTruthy()
    expect(screen.getByTestId('rot-band').getAttribute('data-mode')).toBe('lanes')
    expect(screen.getByTestId('rot-band').getAttribute('data-redup')).toBe('false')
    expect(screen.queryByTestId('rot-backdrop')).toBeNull()
    expect(api.bars).not.toHaveBeenCalled()
    expect(screen.getByTestId('rot-band').querySelectorAll('rect.rot-lane').length).toBeGreaterThan(5)
    expect(screen.getByTestId('rot-periods').textContent).toContain('2023-05')
  })
})

describe('RotationView · 前推只有读数', () => {
  it('没有净值曲线，期次照常列出，不写 0 收益', async () => {
    show(readingsRotationTrack())
    expect(await screen.findByTestId('rot-no-nav')).toBeTruthy()
    expect(screen.queryByTestId('kline-nav')).toBeNull()
    expect(screen.getByTestId('kline-summary').textContent).toContain('前推只有读数，尚无收益')
    expect(screen.getByTestId('rot-period-0').getAttribute('data-selected')).toBe('true')
    expect(screen.queryByTestId('kline-reconcile-fail')).toBeNull()
  })
})

describe('受限策略的卡片', () => {
  const card = { name: '谷底回补 + 管理期货补位（美股）', ledger: 'L-078 R2 / L-086', numbers: '1987–2026 年化 12.40% / −20.55%，持有 11.41% / −50.31%。', source: 'LEDGER L-078' }
  it('汇总说明块：研究版本、窗口与年化回撤、为什么不画；没有按钮，不发请求', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<KlineEntry rankId="l078" data={{ entries: [], pending: '受限数据只给汇总：含 AQR 管理期货收益，原研究限制逐月发布' }} open={false} onToggle={() => undefined} card={card} />)
    const box = screen.getByTestId('kline-restricted-l078')
    expect(box.textContent).toContain('L-078 R2 / L-086')
    expect(box.textContent).toContain('12.40% / −20.55%')
    expect(box.textContent).toContain('含 AQR 管理期货收益，原研究限制逐月发布')
    expect(box.textContent).toContain('不提供逐月持仓')
    expect(screen.queryByTestId('kline-toggle-l078')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(api.track).not.toHaveBeenCalled()
    expect(api.bars).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('非受限的 pending 仍是原来的文字提示', () => {
    render(<KlineEntry rankId="x" data={{ entries: [], pending: '第二批：待做' }} open={false} onToggle={() => undefined} card={card} />)
    expect(screen.getByTestId('kline-pending-x').textContent).toContain('第二批')
    expect(screen.queryByTestId('kline-restricted-x')).toBeNull()
  })
})

describe('rotation/model', () => {
  it('月度日期：同月区间到下月 1 日；日期区间含末日；未结束的延伸到截至日', () => {
    const m = { decided: '2023-09', from: '2023-10', to: '2023-10', picks: [] }
    expect(periodEndMs(m, null)).toBe(Date.UTC(2023, 10, 1))
    const d = { decided: '2026-10-30', from: '2026-11-02', to: '2026-11-27', picks: [] }
    expect(periodEndMs(d, null)).toBe(dayMs('2026-11-28'))
    expect(periodEndMs({ ...d, to: null }, '2026-12-18')).toBe(dayMs('2026-12-19'))
  })
  it('排序、泳道上限、概览', () => {
    const ps = [{ decided: 'b', from: '2020-03-01', to: '2020-03-31', picks: [{ code: 'A', name: 'a', weight: 1 }], ret: 0.1, benchRet: 0.05 }, { decided: 'a', from: '2020-02-01', to: '2020-02-29', picks: [{ code: 'B', name: 'b', weight: 1 }], ret: -0.1, benchRet: 0.05 }]
    expect(sortPeriods(ps).map(p => p.decided)).toEqual(['a', 'b'])
    expect(lanesOf(ps)).toHaveLength(2)
    expect(overview(ps)).toEqual({ total: 2, withBench: 2, beat: 1, gainPeriods: 1, withRet: 2 })
    const many = [{ decided: 'x', from: '2020-01-01', to: null, picks: Array.from({ length: 13 }, (_, i) => ({ code: String(i), name: String(i), weight: 0.1 })) }]
    expect(lanesOf(many)).toBeNull()
  })
})
