import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CbondBsdlForwardRecord, { type CbondBsdlForwardFile } from './CbondBsdlForwardRecord'

// 线上文件会被工作流不断追加；这里保留它的元数据、把记录部分清空，模拟「还没有名单」的初始文件。
const INITIAL = JSON.stringify({
  ...JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/cbond-bsdl-forward/l139.json'), 'utf8')),
  rankings: [], missedRankings: [], bonds: {}, prices: [], index: [], ended: [], recoveries: [],
  latestRanking: null, holdings: [], sleeves: [], periods: [], summary: null, current: null, decision: null, daily: [], versusL093: null,
})

function stub(responses: Array<() => Response>): ReturnType<typeof vi.fn> {
  let i = 0
  const fn = vi.fn(async () => responses[Math.min(i++, responses.length - 1)]())
  vi.stubGlobal('fetch', fn)
  return fn
}
const json = (body: unknown): Response => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

type Picks = CbondBsdlForwardFile['rankings'][number]['picks']
const R1 = { rankDate: '2026-12-31', recordedAt: '2026-12-31T08:30:00Z', listed: 300, rows: 300, eligible: 260, pool: 230, picks: [['113001', '甲转债', 98.5, 5.2, 103.7, 110.2, -10.62, 12.5, 0.31], ['123002', '乙转债', 101.2, 3.1, 104.3, 105.0, -3.62, 14, 0.28]] as Picks }
const R2 = { ...R1, rankDate: '2027-01-29', recordedAt: '2027-01-29T08:30:00Z', picks: [['127003', '丙转债', 99, 6, 105, 112, -11.61, 9.5, 0.4]] as Picks }
const SAMPLE: CbondBsdlForwardFile = {
  since: '2026-12-31',
  rankings: [R1, R2],
  missedRankings: [],
  latestRanking: R2,
  holdings: [
    { code: '113001', name: '甲转债', rankClose: 98.5, premium: 5.2, score: 103.7, last: 101, ret: 0.0254, ended: null },
    { code: '123002', name: '乙转债', rankClose: 101.2, premium: 3.1, score: 104.3, last: 99, ret: -0.0217, ended: null },
  ],
  periods: [{ rankDate: '2026-12-31', execDate: '2027-01-04', until: '2027-01-29', closed: false, picks: 2, turnover: 1, stuck: [], strategyReturn: 0.0123, holdReturn: 0.0045 }],
  summary: {
    from: '2027-01-04', through: '2027-01-29', days: 25, months: 1, closedPeriods: 0,
    strategy: { annual: 0.15, maxDrawdown: -0.021, sharpe: null, total: 0.0108 }, hold: { annual: 0.05, maxDrawdown: -0.015, sharpe: null, total: 0.0045 },
  },
  current: { O1: true, O2: true, O3: false, excess: 0.1, ddDiff: -0.006, sharpeDiff: null },
  decision: null,
  versusL093: { from: '2027-01-04', through: '2027-01-29', strategy: { annual: 0.15, maxDrawdown: -0.021, sharpe: null, total: 0.0108 }, l093: { annual: 0.1, maxDrawdown: -0.03, sharpe: null, total: 0.007 }, excess: 0.05, ddDiff: 0.009, sharpeDiff: null },
}

describe('L-139 转债「模型价 + 双低」前推记录', () => {
  it('没有冻结证据的判词不能在详情页展示', async () => {
    stub([() => json({ ...SAMPLE, latestRanking: R1, rankings: [R1], missedRankings: ['2027-02-26'], decision: { ...SAMPLE.current!, O3: true, sharpeDiff: 0.2, kind: 'first', date: '2030-01-02', months: 36, missed: 1, strategy: SAMPLE.summary!.strategy, hold: SAMPLE.summary!.hold, verdict: '不确定' } })])
    render(<CbondBsdlForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定与冻结记录不符')
    expect(screen.queryByTestId('lab-cbond-bsdl-forward-decision')).toBeNull()
  })

  it('初始文件：还没有名单，写明起点与判定时点', async () => {
    stub([() => json(INITIAL)])
    render(<CbondBsdlForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward')).toBeTruthy())
    const latest = screen.getByTestId('lab-cbond-bsdl-forward-latest').textContent
    expect(latest).toContain('2026-12-31 起每月最后一个交易日收盘后')
    expect(latest).toContain('满 36 个月时判定一次')
    expect(screen.queryByTestId('lab-cbond-bsdl-forward-picks')).toBeNull()
    expect(screen.queryByTestId('lab-cbond-bsdl-forward-vs-l093')).toBeNull()
  })

  it('新名单待买入：列出模型价、偏离、两排名平均；逐期收益、当前读数与对照双低', async () => {
    stub([() => json(SAMPLE)])
    render(<CbondBsdlForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward-picks')).toBeTruthy())
    expect(screen.getByTestId('lab-cbond-bsdl-forward-latest').textContent).toContain('能算模型价的 230 只')
    const picks = screen.getByTestId('lab-cbond-bsdl-forward-picks')
    expect(picks.querySelectorAll('tbody tr').length).toBe(1)
    expect(picks.textContent).toContain('丙转债（127003）')
    expect(picks.textContent).toContain('112.00')
    expect(picks.textContent).toContain('−11.61%')
    expect(picks.textContent).toContain('9.5')
    const rows = screen.getByTestId('lab-cbond-bsdl-forward-periods').querySelectorAll('tbody tr')
    expect(rows[0].textContent).toContain('+1.23%')
    expect(rows[0].textContent).toContain('进行中')
    expect(screen.getByTestId('lab-cbond-bsdl-forward-summary').textContent).toContain('不下结论')
    const vs = screen.getByTestId('lab-cbond-bsdl-forward-vs-l093').textContent
    expect(vs).toContain('只报告，不参与判定')
    expect(vs).toContain('+5.00')
  })

  it('已买入：持仓带上排序日的模型价；漏记月份', async () => {
    stub([() => json({ ...SAMPLE, latestRanking: R1, rankings: [R1], missedRankings: ['2027-02-26'] })])
    render(<CbondBsdlForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward-picks')).toBeTruthy())
    expect(screen.getByTestId('lab-cbond-bsdl-forward-latest').textContent).toContain('已于 2027-01-04 收盘买入')
    const picks = screen.getByTestId('lab-cbond-bsdl-forward-picks')
    expect(picks.querySelectorAll('tbody tr').length).toBe(2)
    expect(picks.textContent).toContain('110.20')
    expect(picks.textContent).toContain('+2.54%')
    expect(screen.getByTestId('lab-cbond-bsdl-forward-missing').textContent).toContain('2027-02-26')
  })

  it('加载失败有提示，重试后恢复', async () => {
    const fn = stub([() => new Response('err', { status: 500 }), () => json(SAMPLE)])
    render(<CbondBsdlForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward-error')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('前推记录暂时取不到')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByTestId('lab-cbond-bsdl-forward-periods')).toBeTruthy())
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
