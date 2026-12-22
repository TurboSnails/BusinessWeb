import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { EarningsTrack } from './EarningsTrack.tsx'

const fc = { asOf: '2026-01-10', eps: 1, revenue: 1e9, currency: 'USD', source: 'SrcA', analysts: 10, revenueAnalysts: 8 }
const ev = (o: object) => ({ market: 'us', code: 'AAA', name: 'A', date: '2026-02-01', period: 'Q4', periodEnd: '2025-12-31', forecasts: [fc], result: null, ...o })
const body = {
  schemaVersion: 1, asOf: '2026-03-01',
  events: [
    ev({ result: { asOf: '2026-02-01', epsActual: 1.2, revenueActual: 9e8, currency: 'USD', source: 'SrcB', revenuePeriodEnd: '2025-12-31' } }),
    ev({ date: '2026-05-01', period: 'Q1', periodEnd: '2026-03-31' }),
    ev({ code: 'BBB', name: 'B', forecasts: [] }),
  ],
}
afterEach(() => { cleanup(); resetDataJsonCache(); vi.unstubAllGlobals() })
const serve = (b: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(b), { status: ok ? 200 : 500 })))

describe('EarningsTrack', () => {
  it('renders section, upcoming and history with sources and surprise', async () => {
    serve(body)
    const { container } = render(<EarningsTrack market="us" code="AAA" />)
    const sec = container.querySelector('#cd-earnings-track')!
    expect(sec.getAttribute('data-cd-title')).toBe('财报预期追踪')
    await screen.findByText('未来披露')
    expect(screen.getByText('历史披露')).toBeTruthy()
    expect(screen.getByText('高于预期')).toBeTruthy()
    expect(screen.getByText('低于预期')).toBeTruthy()
    expect(screen.getAllByText(/SrcA/).length).toBeGreaterThan(0)
    expect(screen.getByText(/披露日前最后一次存档/)).toBeTruthy()
    expect(screen.getByText(/首次收录日/)).toBeTruthy()
  })
  it('switching stocks does not leak the previous stock', async () => {
    serve(body)
    const { rerender } = render(<EarningsTrack market="us" code="AAA" />)
    await screen.findByText('历史披露')
    rerender(<EarningsTrack market="us" code="BBB" />)
    // 切换后先经过「加载中」，等新公司的内容出来再判断有没有残留
    await screen.findByText('无事前预期，也无结果数值。')
    // 「未来披露」与「高于预期」只有 AAA 有；「历史披露」两家都有，不能用来判断
    expect(screen.queryByText('未来披露')).toBeNull()
    expect(screen.queryByText('高于预期')).toBeNull()
  })
  it('shows an empty note for unknown stock', async () => {
    serve(body)
    render(<EarningsTrack market="hk" code="1" />)
    await screen.findByText(/暂无这家公司/)
  })
  it('isolates a load failure, offers retry, and rejects malformed data', async () => {
    serve(body, false)
    const { unmount } = render(<EarningsTrack market="us" code="AAA" />)
    await screen.findByText(/不影响本页其他内容/)
    unmount(); resetDataJsonCache()
    serve({ ...body, asOf: 'bad' })
    render(<EarningsTrack market="us" code="AAA" />)
    await screen.findByText(/数据结构异常/)
    serve(body)
    fireEvent.click(screen.getByText('重试'))
    await screen.findByText('历史披露')
  })
})
