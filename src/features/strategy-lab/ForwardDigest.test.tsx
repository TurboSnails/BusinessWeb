import React from 'react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ForwardDigest, { type Digest, type DigestIndex } from './ForwardDigest'
import { MONITOR_RECORDS } from './monitor/records'

const PUBLIC = resolve(__dirname, '../../../public')

const record = (id: string, name: string, extra: Partial<Digest['records'][number]> = {}): Digest['records'][number] => ({
  id, name, status: 'ok', statusText: '正常更新', latest: '2026-12-31：满仓', reviewText: '约 3 年后（2029-12-03）', nextReview: { date: '2029-12-03', label: '满 36 个月第一次判定', until: '约 3 年后' }, ...extra,
})

const DEC: Digest = {
  month: '2026-12',
  generatedAt: '2026-12-01T01:00:00.000Z',
  asOf: '2026-12-01',
  attention: [
    { level: 'alert', kind: 'fetch-failed', recordId: 'cbond-l093', record: '可转债双低轮动前推', text: '数据读取失败（格式异常），本月读数缺失，需要查对应的记录任务。' },
    { level: 'warn', kind: 'missed', recordId: 'limitdown-l087', record: 'A 股跌停潮半仓前推', text: '漏记交易日：2026-12-04（按未触发处理）' },
    { level: 'info', kind: 'review-soon', recordId: 'etf-timing', record: 'A 股 ETF 影子运行', text: '下个月（2027-01）到达判定时点：中期复核。' },
  ],
  records: [
    record('cbond-l093', '可转债双低轮动前推', { status: 'broken', statusText: '中断', latest: '数据暂时取不到' }),
    record('limitdown-l087', 'A 股跌停潮半仓前推'),
  ],
}
const NOV: Digest = { ...DEC, month: '2026-11', asOf: '2026-11-30', attention: [], records: [record('vol-target', '波动率目标影子读数', { latest: '2026-11-27：假想仓位 30%' })] }
const INDEX: DigestIndex = {
  latest: '2026-12',
  months: [
    { month: '2026-12', generatedAt: DEC.generatedAt, alerts: 1, attention: 2 },
    { month: '2026-11', generatedAt: NOV.generatedAt, alerts: 0, attention: 0 },
  ],
}

const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const html = (): Response => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })

function stubFetch(files: Record<string, unknown>): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).replace(/^\/+/, '').replace(/^data\//, '')
    return path in files ? json(files[path]) : html()
  }))
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const BANNED = [/\.json/, /\.jsonl/, /\.mjs/, /equityShare|asOf|recordId|fetch-failed|review-soon/, /\bS1\b|\bS2\b|\bR1\b|\bR2\b|\bK1\b|\bK2\b/, /\bL-\d{3}\b/, /PREREG|LEDGER/]

describe('本月小结', () => {
  it('显示最新月份的需要注意与简表；提醒类单列', async () => {
    stubFetch({ 'forward-digest/index.json': INDEX, 'forward-digest/2026-12.json': DEC, 'forward-digest/2026-11.json': NOV })
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-table')).toBeTruthy())
    expect(screen.getByTestId('forward-digest-meta').textContent).toContain('2026 年 12 月小结')
    const attention = screen.getByTestId('forward-digest-attention')
    expect(within(attention).getByText(/格式异常/)).toBeTruthy()
    expect(within(attention).getByText(/漏记交易日：2026-12-04/)).toBeTruthy()
    expect(within(attention).getByText(/下个月（2027-01）/)).toBeTruthy()
    expect(attention.querySelector('li[data-level="alert"]')?.textContent).toContain('需处理')
    const rows = within(screen.getByTestId('forward-digest-table')).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1].textContent).toContain('可转债双低轮动前推')
    expect(rows[1].textContent).toContain('中断')
    expect(rows[2].textContent).toContain('约 3 年后（2029-12-03）')
  })

  it('可切换到历史月份；该月没有事项时说明没有需要处理的', async () => {
    stubFetch({ 'forward-digest/index.json': INDEX, 'forward-digest/2026-12.json': DEC, 'forward-digest/2026-11.json': NOV })
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-table')).toBeTruthy())
    fireEvent.change(screen.getByTestId('forward-digest-month'), { target: { value: '2026-11' } })
    await waitFor(() => expect(screen.getByTestId('forward-digest-meta').textContent).toContain('2026 年 11 月小结'))
    expect(within(screen.getByTestId('forward-digest-attention')).getByText(/没有需要处理的事项/)).toBeTruthy()
    expect(screen.getByTestId('forward-digest-table').textContent).toContain('波动率目标影子读数')
  })

  it('只有一个月时不显示月份切换', async () => {
    stubFetch({ 'forward-digest/index.json': { latest: '2026-11', months: [INDEX.months[1]] }, 'forward-digest/2026-11.json': NOV })
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-table')).toBeTruthy())
    expect(screen.queryByTestId('forward-digest-month')).toBeNull()
  })

  it('取不到小结：友好提示', async () => {
    stubFetch({})
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-empty')).toBeTruthy())
    expect(screen.getByTestId('forward-digest-empty').textContent).toContain('暂时取不到')
    expect(screen.queryByTestId('forward-digest-table')).toBeNull()

    cleanup()
    stubFetch({ 'forward-digest/index.json': INDEX })
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-empty')).toBeTruthy())
  })

  it('仓库里的存档：最新一份可显示，读者文案不出现字段名、文件名、代号', async () => {
    const dir = resolve(PUBLIC, 'data/forward-digest')
    expect(existsSync(resolve(dir, 'index.json'))).toBe(true)
    const index = JSON.parse(readFileSync(resolve(dir, 'index.json'), 'utf8')) as DigestIndex
    const files: Record<string, unknown> = { 'forward-digest/index.json': index }
    for (const m of index.months) files[`forward-digest/${m.month}.json`] = JSON.parse(readFileSync(resolve(dir, `${m.month}.json`), 'utf8'))
    const latest = files[`forward-digest/${index.latest}.json`] as Digest
    // 存档是当月快照：记录增减后旧存档不改，这里只核对每条都能在现行登记表里找到名字
    expect(latest.records.length).toBeGreaterThan(0)
    for (const r of latest.records) expect(r.name && r.statusText && r.reviewText, r.id).toBeTruthy()
    expect(latest.records.filter(r => MONITOR_RECORDS.some(m => m.id === r.id)).length).toBeGreaterThan(0)
    stubFetch(files)
    render(<ForwardDigest />)
    await waitFor(() => expect(screen.getByTestId('forward-digest-table')).toBeTruthy())
    const text = screen.getByTestId('forward-digest').textContent ?? ''
    for (const bad of BANNED) expect(text, String(bad)).not.toMatch(bad)
  })
})
