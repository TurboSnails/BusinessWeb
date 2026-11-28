import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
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
    expect(screen.getByText(/A股 · 6 只/)).toBeTruthy()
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
})
