import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import QqqRiskCard, { QqqRiskView } from './QqqRiskCard'
import StrategyView from './StrategyView'
import type { QqqRiskReading } from './qqqRisk'

vi.mock('../macro-posture/composite/load', () => ({
  useCompositePosture: vi.fn(() => ({ status: 'loading' })),
  tierDef: vi.fn(),
}))

afterEach(() => {
  cleanup()
  resetDataJsonCache()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const reading = (over: Partial<QqqRiskReading> = {}): QqqRiskReading => ({
  date: '2026-12-14',
  close: 631.8,
  ma200: 600,
  ma250: 580,
  dev200: 631.8 / 600 - 1,
  dev250: 631.8 / 580 - 1,
  high: 650,
  highDate: '2026-11-03',
  drawdown: 631.8 / 650 - 1,
  triggered: false,
  droppedIntraday: true,
  ...over,
})

const noop = () => {}

describe('QqqRiskView 展示', () => {
  it('未触发：说未触发、不代表安全；列出收盘日期、收盘、两条均线与偏离、距一年最高回撤', () => {
    render(<QqqRiskView state={{ status: 'ready', reading: reading() }} onRetry={noop} />)
    const card = screen.getByTestId('cs-qqq')
    expect(card.tagName).toBe('ASIDE')
    expect(screen.getByRole('complementary', { name: '纳指 100（QQQ）走弱提醒' })).toBe(card)
    const status = screen.getByTestId('cs-qqq-status')
    expect(status.dataset.triggered).toBe('false')
    expect(status.textContent).toContain('没走弱')
    expect(status.textContent).toContain('这不代表安全')
    expect(status.textContent).not.toMatch(/(?<!不代表)安全/)
    const facts = screen.getByTestId('cs-qqq-facts').textContent ?? ''
    expect(facts).toContain('2026-12-14')
    expect(facts).toContain('631.80')
    expect(facts).toContain('近 200 天平均价600.00 +5.3%')
    expect(facts).toContain('近 250 天平均价（参考）580.00 +8.9%')
    expect(facts).toContain('−2.8%')
    expect(facts).toContain('最高在 2026-11-03')
    expect(screen.getByTestId('cs-qqq-intraday').textContent).toContain('盘中价已剔除')
  })

  it('已触发：提醒在走弱，但不叫人卖', () => {
    render(<QqqRiskView state={{ status: 'ready', reading: reading({ close: 590, dev200: 590 / 600 - 1, triggered: true, droppedIntraday: false }) }} onRetry={noop} />)
    const status = screen.getByTestId('cs-qqq-status')
    expect(status.dataset.triggered).toBe('true')
    expect(status.className).toContain('cs-qqq__status--warn')
    expect(status.textContent).toContain('在走弱')
    expect(status.textContent).toContain('可能还会跌。只是提醒，不用因此卖')
    expect(screen.getByTestId('cs-qqq-facts').textContent).toContain('−1.7%')
    expect(screen.queryByTestId('cs-qqq-intraday')).toBeNull()
  })

  it('依据默认收起，列出审核过的研究数字与局限，文案不用冒号分号', () => {
    render(<QqqRiskView state={{ status: 'ready', reading: reading() }} onRetry={noop} />)
    const ev = screen.getByTestId('cs-qqq-evidence') as HTMLDetailsElement
    expect(ev.tagName).toBe('DETAILS')
    expect(ev.open).toBe(false)
    const text = ev.textContent ?? ''
    for (const s of [
      '2000-04 至 2026-11', '前一天收盘', '短期国债', '每次买或卖扣 0.1%',
      '一直拿着，每年赚 7.65%，最深跌 81.70%',
      '按 200 天平均价卖，每年赚 8.16%，最深跌 39.03%',
      '按 250 天平均价卖，每年赚 7.85%，最深跌 31.75%（只看月底是 25.64%）',
      '也可能跌超过 30%',
      '从 2004-12 算起，按 200 天平均价每年赚 9.49%，一直拿着赚 14.58%，会错过反弹',
      '这里的历史只在月底换',
    ]) expect(text).toContain(s)
    expect(ev.querySelector('a')).toBeNull()
    const all = screen.getByTestId('cs-qqq').textContent ?? ''
    expect(all).not.toMatch(/[:：;；]/)
  })

  it('加载中、异常、过期都不出当前结论；异常与过期可重试', () => {
    const onRetry = vi.fn()
    const { rerender } = render(<QqqRiskView state={{ status: 'loading' }} onRetry={onRetry} />)
    expect(screen.getByTestId('cs-qqq').textContent).toContain('加载中')
    expect(screen.getByTestId('cs-qqq').getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByTestId('cs-qqq-status')).toBeNull()

    rerender(<QqqRiskView state={{ status: 'invalid', message: '历史不足 250 个交易日' }} onRetry={onRetry} />)
    const err = screen.getByTestId('cs-qqq-error')
    expect(err.textContent).toContain('不给当前结论')
    expect(err.textContent).toContain('历史不足')
    expect(screen.queryByTestId('cs-qqq-status')).toBeNull()
    fireEvent.click(within(err).getByRole('button', { name: '重试读取 QQQ 数据' }))
    expect(onRetry).toHaveBeenCalledTimes(1)

    rerender(<QqqRiskView state={{ status: 'stale', date: '2026-12-01', ageDays: 9 }} onRetry={onRetry} />)
    const stale = screen.getByTestId('cs-qqq-stale')
    expect(stale.textContent).toContain('停在 2026-12-01，距今 9 天，超过 5 天不给当前结论')
    expect(screen.queryByTestId('cs-qqq-facts')).toBeNull()
    fireEvent.click(within(stale).getByRole('button', { name: '重试读取 QQQ 数据' }))
    expect(onRetry).toHaveBeenCalledTimes(2)
    // 依据始终可看
    expect(screen.getByTestId('cs-qqq-evidence')).toBeTruthy()
  })
})

function qqqFile(): Record<string, unknown> {
  const n = 300
  const end = Date.parse('2026-12-15T00:00:00Z')
  const dates = Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10))
  const close = Array.from({ length: n }, () => 100)
  close[n - 2] = 90 // 已收盘的 12-14 跌破
  close[n - 1] = 200 // 12-15 盘中价，应剔除
  return { asOf: '2026-12-15', fetchedAt: '2026-12-15T16:26:09.618Z', dates, close }
}

const okResponse = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) }) as unknown as Response

describe('QqqRiskCard 独立加载', () => {
  it('读 portfolio-prices/QQQ.json，失败后重试成功，剔除盘中价', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-16T15:00:00Z'))
    const fetcher = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 } as Response)
      .mockResolvedValueOnce(okResponse(qqqFile()))
    render(<QqqRiskCard fetcher={fetcher as unknown as typeof fetch} />)
    const err = await screen.findByTestId('cs-qqq-error')
    expect(String(fetcher.mock.calls[0][0])).toMatch(/data\/portfolio-prices\/QQQ\.json$/)
    fireEvent.click(within(err).getByRole('button', { name: '重试读取 QQQ 数据' }))
    const status = await screen.findByTestId('cs-qqq-status')
    expect(status.dataset.triggered).toBe('true')
    expect(screen.getByTestId('cs-qqq-facts').textContent).toContain('2026-12-14')
    expect(screen.getByTestId('cs-qqq-facts').textContent).toContain('90.00')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('过期数据显示过期并可重试', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-25T15:00:00Z'))
    const fetcher = vi.fn().mockResolvedValue(okResponse(qqqFile()))
    render(<QqqRiskCard fetcher={fetcher as unknown as typeof fetch} />)
    const stale = await screen.findByTestId('cs-qqq-stale')
    expect(stale.textContent).toContain('2026-12-14')
    expect(screen.queryByTestId('cs-qqq-status')).toBeNull()
  })
})

describe('StrategyView 中的位置', () => {
  it('综合策略读数失败时 QQQ 卡照常出现，不被阻塞', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse(qqqFile())))
    render(<MemoryRouter><StrategyView state={{ status: 'error', message: 'HTTP 500' }} onRetry={noop} /></MemoryRouter>)
    expect(screen.getByTestId('cs-error')).toBeTruthy()
    expect(screen.getByTestId('cs-qqq')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('QQQ 读数加载中…')).toBeNull())
  })
})
