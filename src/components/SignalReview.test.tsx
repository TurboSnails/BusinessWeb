import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SignalReview from './SignalReview'
import { LEDGER_FIRST_YEAR } from '../features/signals/ledgerStart'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })
const respond = (ledgers: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const year = /signal-ledger-(\d{4})/.exec(url)?.[1] ?? ''
  return ledgers[year] ? { ok: true, json: async () => ledgers[year] } : { ok: false, json: async () => null }
}))

describe('SignalReview', () => {
  it('样本期不足时只说明进度', async () => {
    const y = String(new Date().getFullYear())
    respond({ [y]: { schemaVersion: 1, snapshots: { [`${y}-10-20`]: {} } } })
    render(<SignalReview />)
    expect(await screen.findByText(new RegExp(`台账从 ${y}-10-20 开始记录，目前 1 期`))).toBeTruthy()
    expect(document.querySelector('.pf-plain')?.textContent).toContain(`记录时间还太短，看不出有没有用，${y}-11-17 之后才有第一次结果`)
  })

  it('满 28 天后按市场列出各信号组表现', async () => {
    // 跨年合并要求去年也在台账起始年之后
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${LEDGER_FIRST_YEAR + 1}-03-01T00:00:00Z`))
    const y = new Date().getFullYear()
    const rows = (p: number) => Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`cn:A${i}`, [p, 0, null, null, null, -1]]))
    respond({ [String(y - 1)]: { schemaVersion: 1, snapshots: { [`${y - 1}-11-01`]: rows(100) } }, [String(y)]: { schemaVersion: 1, snapshots: { [`${y}-01-10`]: rows(110) } } })
    render(<SignalReview />)
    expect(await screen.findByText('评级：优先关注')).toBeTruthy()
    expect(screen.getByText(/A 股 · 6 只/)).toBeTruthy()
  })

  it('不请求台账起始年之前的年份', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${LEDGER_FIRST_YEAR}-11-28T00:00:00Z`))
    respond({ [String(LEDGER_FIRST_YEAR)]: { schemaVersion: 1, snapshots: { [`${LEDGER_FIRST_YEAR}-10-20`]: {} } } })
    render(<SignalReview />)
    await screen.findByText(/台账从/)
    const urls = (fetch as unknown as { mock: { calls: [string][] } }).mock.calls.map(c => c[0])
    expect(urls).toEqual([expect.stringContaining(`signal-ledger-${LEDGER_FIRST_YEAR}.json`)])
  })

  it('收起时一句话说出雷达挑中的公司比同市场好还是差', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${LEDGER_FIRST_YEAR + 1}-03-01T00:00:00Z`))
    const y = new Date().getFullYear()
    const rows = (up: number) => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`cn:A${i}`, [i < 5 ? up : 100, 0, null, null, null, i < 5 ? 1 : -1]]))
    respond({ [String(y)]: { schemaVersion: 1, snapshots: { [`${y}-01-10`]: rows(100), [`${y}-02-20`]: rows(110) } } })
    render(<SignalReview />)
    await screen.findByRole('heading', { name: '信号复盘：这些信号事后有没有用' })
    expect(document.querySelector('.pf-plain')?.textContent).toBe('这 41 天，雷达挑的公司和同市场平均比：A 股多赚 5.0 个百分点。时间还短，看不出好坏。')
    expect(document.querySelector('details')?.open).toBe(false)
  })

  it.each(['find', 'print', 'anchor'])('屏外复盘在 %s 时读取，等首屏完成后复用同一请求', async trigger => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
    const y = new Date().getFullYear()
    respond({ [y]: { schemaVersion: 1, snapshots: { [y + '-10-20']: {} } } })
    const { rerender } = render(<SignalReview enabled={false} />)
    if (trigger === 'find') fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    if (trigger === 'print') fireEvent(window, new Event('beforeprint'))
    expect(fetch).not.toHaveBeenCalled()
    rerender(<SignalReview targeted={trigger === 'anchor'} />)
    await screen.findByText(/台账从/)
    if (trigger === 'anchor') expect(document.querySelector('details')?.open).toBe(true)
  })

  it('读取失败时只提示读不到，不给结论', async () => {
    respond({})
    render(<SignalReview />)
    expect(await screen.findByText('信号台账暂时无法加载。')).toBeTruthy()
    expect(document.querySelector('.pf-plain')).toBeNull()
  })
})
