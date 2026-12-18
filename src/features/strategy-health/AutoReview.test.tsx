import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AutoReview, byMagnitude, drawdownChange, gapChange, lastInterval, nextSteps, reason, sortedHistory } from './AutoReview'
import { measure, type Point } from './metrics'
import type { Health } from './health'
import type { Episode } from './alertTypes'

const pts = (rows: [string, number, number][]): Point[] => rows.map(([date, nav, benchmark]) => ({ date, nav, benchmark }))
const row = (o: Record<string, unknown> = {}, points = pts([['2026-12-14', 100, 100], ['2026-12-15', 110, 105], ['2026-12-16', 99, 105]])) =>
  ({ metrics: measure(points), path: { mode: 'ready', reference: false }, problem: false, ...o }) as unknown as Health
const ep = (o: Partial<Episode> = {}): Episode => ({
  kind: 'behind', anchor: '2026-11-01', triggered: '2026-12-01', triggerValue: -0.0312,
  ended: null, worst: -0.0456, worstDate: '2026-12-10', current: -0.04, ...o,
})

describe('AutoReview', () => {
  it('手算：区间收益用净值比值，不用累计收益相减', () => {
    const r = lastInterval(row())!
    // 策略 99/110-1=-10%，基准 105/105-1=0；累计相减会得到 −11%−5% 之类的错值
    expect(r.strategy).toBeCloseTo(-0.1, 10)
    expect(r.benchmark).toBeCloseTo(0, 10)
    expect(r.gap).toBeCloseTo(-0.1, 10)
    expect(r.cumulativeBefore).toBeCloseTo(0.05, 10)
    expect(r.cumulativeAfter).toBeCloseTo(-0.06, 10)
    render(<AutoReview row={row()} history={[]} />)
    expect(screen.getByText(/2026-12-15 至 2026-12-16，策略 −10.00%，基准 0.00%，收益差 −10.00 个百分点/)).toBeTruthy()
    expect(screen.getByText(/累计差转为落后/)).toBeTruthy()
    expect(screen.getByText(/当前回撤 0.00% → −10.00%，回撤加深/)).toBeTruthy()
  })
  it('累计差与回撤方向', () => {
    expect(gapChange(-0.02, -0.05)).toBe('落后扩大')
    expect(gapChange(-0.05, -0.02)).toBe('落后收窄')
    expect(gapChange(0.02, 0.05)).toBe('领先扩大')
    expect(gapChange(0.05, 0.02)).toBe('领先收窄')
    expect(gapChange(-0.01, 0.01)).toBe('累计差转为领先')
    expect(gapChange(0.01, 0.01)).toBe('累计差不变')
    expect(drawdownChange(-0.1, -0.05)).toBe('回撤收窄')
    expect(drawdownChange(-0.05, 0)).toBe('回到高点')
    expect(drawdownChange(0, 0)).toBe('仍在高点')
    expect(drawdownChange(-0.1, -1e-6)).toBe('回撤收窄')
    expect(drawdownChange(-0.1, -1e-13)).toBe('回到高点')
    expect(drawdownChange(1e-13, 0)).toBe('仍在高点')
  })
  it('状态分离：参考、待结算、无数据不推导；陈旧只标历史', () => {
    for (const r of [row({ path: { mode: 'ready', reference: true } }), row({ metrics: null, path: { mode: 'waiting' } }), row({ metrics: null, path: undefined })]) {
      const { container, unmount } = render(<AutoReview row={r} history={[]} />)
      expect(container.textContent).not.toMatch(/策略 [+−]/)
      unmount()
    }
    render(<AutoReview row={row({ problem: true })} history={[]} />)
    expect(screen.getByText(/仅作历史回看/)).toBeTruthy()
    expect(screen.getByText(/历史区间 2026-12-15/)).toBeTruthy()
    expect(screen.getByText(/末次回撤/)).toBeTruthy()
    expect(screen.queryByText(/当前回撤/)).toBeNull()
  })
  it('边界：只有两个点；不足两个点', () => {
    const two = row({}, pts([['2026-12-15', 100, 100], ['2026-12-16', 101, 100]]))
    expect(lastInterval(two)!.gap).toBeCloseTo(0.01, 10)
    expect(lastInterval({ metrics: { trail: [{}] } } as unknown as Health)).toBeNull()
  })
  it('预警历史：按触发时间倒序，单位与解除/持续准确', () => {
    const list = [ep({ triggered: '2026-10-01', ended: '2026-10-20', kind: 'drawdown', triggerValue: -0.0512, worst: -0.08, worstDate: '2026-10-09' }), ep()]
    expect(sortedHistory(list).map(e => e.triggered)).toEqual(['2026-12-01', '2026-10-01'])
    render(<AutoReview row={row()} history={list} />)
    expect(screen.getByText('预警历史（2 次）')).toBeTruthy()
    expect(screen.getByText('2026-12-01 · −3.12 个百分点')).toBeTruthy()
    expect(screen.getByText('2026-12-10 · −4.56 个百分点')).toBeTruthy()
    expect(screen.getByText(/截至记录仍持续 · 最近 −4.00 个百分点/)).toBeTruthy()
    expect(screen.getByText('2026-10-01 · −5.12%')).toBeTruthy()
    expect(screen.getByText('2026-10-20')).toBeTruthy()
    expect(screen.getByText(/失败或到期复核不属于收益触发/)).toBeTruthy()
  })
  it('空历史，且不含买卖建议', () => {
    const { container } = render(<AutoReview row={row()} history={[]} />)
    expect(screen.getByText('没有收益触发记录。')).toBeTruthy()
    expect(container.textContent).not.toMatch(/买入|卖出|加仓|减仓/)
  })
  it('触发原因：幅度达线与持续满天数分开', () => {
    expect(byMagnitude(ep({ triggerValue: -0.03 }))).toBe(true)
    expect(byMagnitude(ep({ triggerValue: -0.0299 }))).toBe(false)
    expect(reason(ep({ triggerValue: -0.0299 }))).toBe('持续满 30 个自然日触发，首日幅度未达 −3.00 个百分点')
    expect(reason(ep({ kind: 'drawdown', triggerValue: -0.052 }))).toBe('幅度触发，达 −5.00%')
    render(<AutoReview row={row()} history={[ep({ triggerValue: -0.01 })]} />)
    expect(screen.getByText(/持续满 30 个自然日触发/)).toBeTruthy()
  })
  it('极小回撤不写回到高点，四舍五入为零标不足 0.01', () => {
    const tiny = row({}, pts([['2026-12-14', 100, 100], ['2026-12-15', 110, 100], ['2026-12-16', 110 * (1 - 1e-6), 100]]))
    const { container } = render(<AutoReview row={tiny} history={[]} />)
    expect(container.textContent).toMatch(/当前回撤 0.00% → −不足 0.01%/)
    expect(container.textContent).not.toMatch(/回到高点/)
    expect(container.textContent).toMatch(/策略 −不足 0.01%/)
  })
  it('下一步按状态具体核对，正文无冒号分号，标明默认对照', () => {
    const h = row({ path: { mode: 'ready', reference: false, benchmark: '沪深300' } })
    const r = lastInterval(h)!
    expect(nextSteps(h, r, [], false)).toBe('核对累计落后 6.00 个百分点是否追平，核对净值能否收复 2026-12-15 的上个高点。')
    expect(nextSteps(h, r, [], true)).toMatch(/^先核对数据日期/)
    const ok = row({}, pts([['2026-12-15', 100, 100], ['2026-12-16', 101, 100]]))
    expect(nextSteps(ok, lastInterval(ok)!, [ep({ ended: '2026-12-10' })], false)).toBe('核对最近解除日 2026-12-10 与当前读数一致。')
    expect(nextSteps(ok, lastInterval(ok)!, [], false)).toBe('核对下一观测日策略与基准净值是否同日入账。')
    const { container } = render(<AutoReview row={h} history={[]} />)
    expect(screen.getByText(/仅按默认对照 沪深300复盘/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/[:：;；]/)
  })
})
