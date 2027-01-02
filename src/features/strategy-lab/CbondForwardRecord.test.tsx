import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CbondForwardRecord, { type CbondForwardFile } from './CbondForwardRecord'

// 线上文件会被工作流不断追加记录；这里保留它的元数据、把记录部分清空，模拟「还没有名单」的初始文件。
const INITIAL = JSON.stringify({
  ...JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/cbond-forward/l093.json'), 'utf8')),
  rankings: [], missedRankings: [], bonds: {}, prices: [], index: [], ended: [], recoveries: [],
  latestRanking: null, holdings: [], sleeves: [], periods: [], summary: null, current: null, decision: null, daily: [],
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

const R1 = { rankDate: '2026-11-30', recordedAt: '2026-11-30T08:30:00Z', listed: 315, rows: 315, eligible: 290, picks: [['113001', '甲转债', 98.5, 5.2, 103.7], ['123002', '乙转债', 101.2, 3.1, 104.3]] as CbondForwardFile['rankings'][number]['picks'] }
const R2 = { ...R1, rankDate: '2026-12-31', recordedAt: '2026-12-31T08:30:00Z', picks: [['127003', '丙转债', 99, 6, 105]] as CbondForwardFile['rankings'][number]['picks'] }
const SAMPLE: CbondForwardFile = {
  since: '2026-11-30',
  rankings: [R1, R2],
  missedRankings: [],
  latestRanking: R2,
  holdings: [
    { code: '113001', name: '甲转债', rankClose: 98.5, premium: 5.2, score: 103.7, last: 101, ret: 0.0254, ended: null },
    { code: '123002', name: '乙转债', rankClose: 101.2, premium: 3.1, score: 104.3, last: 99, ret: -0.0217, ended: null },
  ],
  periods: [{ rankDate: '2026-11-30', execDate: '2026-12-01', until: '2026-12-31', closed: false, picks: 2, turnover: 1, stuck: [], strategyReturn: 0.0123, holdReturn: 0.0045 }],
  summary: {
    from: '2026-12-01', through: '2026-12-31', days: 22, months: 1, closedPeriods: 0,
    strategy: { annual: 0.15, maxDrawdown: -0.021, sharpe: null, total: 0.0108 }, hold: { annual: 0.05, maxDrawdown: -0.015, sharpe: null, total: 0.0045 },
  },
  current: { O1: true, O2: true, O3: false, excess: 0.1, ddDiff: -0.006, sharpeDiff: null },
  decision: null,
}

describe('L-093 可转债双低前推记录', () => {
  it('没有冻结证据的判词不能在详情页展示', async () => {
    stub([() => json({ ...SAMPLE, latestRanking: R1, rankings: [R1], missedRankings: ['2027-01-29'], decision: { ...SAMPLE.current!, O3: true, sharpeDiff: 0.2, kind: 'first', date: '2029-12-03', months: 36, missed: 1, strategy: SAMPLE.summary!.strategy, hold: SAMPLE.summary!.hold, verdict: '不确定' } })])
    render(<CbondForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定与冻结记录不符')
    expect(screen.queryByTestId('lab-cbond-forward-decision')).toBeNull()
  })

  it('初始文件：还没有名单，写明判定时点', async () => {
    stub([() => json(INITIAL)])
    render(<CbondForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-forward')).toBeTruthy())
    const latest = screen.getByTestId('lab-cbond-forward-latest').textContent
    expect(latest).toContain('2026-11-30 起每月最后一个交易日收盘后')
    expect(latest).toContain('满 36 个月时判定一次')
    expect(screen.queryByTestId('lab-cbond-forward-picks')).toBeNull()
    expect(screen.queryByTestId('lab-cbond-forward-periods')).toBeNull()
  })

  it('新名单待买入：列出名单、逐期收益与当前读数', async () => {
    stub([() => json(SAMPLE)])
    render(<CbondForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-forward-picks')).toBeTruthy())
    expect(screen.getByTestId('lab-cbond-forward-latest').textContent).toContain('下一个交易日收盘买入')
    const picks = screen.getByTestId('lab-cbond-forward-picks')
    expect(picks.querySelectorAll('tbody tr').length).toBe(1)
    expect(picks.textContent).toContain('丙转债（127003）')
    const rows = screen.getByTestId('lab-cbond-forward-periods').querySelectorAll('tbody tr')
    expect(rows.length).toBe(1)
    expect(rows[0].textContent).toContain('+1.23%')
    expect(rows[0].textContent).toContain('+0.78')
    expect(rows[0].textContent).toContain('进行中')
    const summary = screen.getByTestId('lab-cbond-forward-summary').textContent
    expect(summary).toContain('不下结论')
    expect(summary).toContain('月数不够')
  })

  it('已买入：显示持仓与买入以来收益；漏记月份', async () => {
    stub([() => json({ ...SAMPLE, latestRanking: R1, rankings: [R1], missedRankings: ['2027-01-29'] })])
    render(<CbondForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-forward-picks')).toBeTruthy())
    expect(screen.getByTestId('lab-cbond-forward-latest').textContent).toContain('已于 2026-12-01 收盘买入')
    const picks = screen.getByTestId('lab-cbond-forward-picks')
    expect(picks.querySelectorAll('tbody tr').length).toBe(2)
    expect(picks.textContent).toContain('+2.54%')
    expect(picks.textContent).toContain('−2.17%')
    expect(screen.getByTestId('lab-cbond-forward-missing').textContent).toContain('2027-01-29')
  })

  it('加载失败有提示，重试后恢复', async () => {
    const fn = stub([() => new Response('err', { status: 500 }), () => json(SAMPLE)])
    render(<CbondForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-cbond-forward-error')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('可转债双低前推记录暂时取不到')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByTestId('lab-cbond-forward-periods')).toBeTruthy())
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
