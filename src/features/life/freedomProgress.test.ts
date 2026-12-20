import { describe, expect, it } from 'vitest'
import type { RiskView } from '../invest-desk/riskModel'
import { freedomProgress } from './freedomProgress'

const ok = (yuan: number, stale = false): RiskView => ({
  status: 'ok', asOf: '2026-12-18', ageDays: 3, stale,
  total: BigInt(yuan * 100), securities: 0n, cash: 0n, top: [], topShare: 0, cashShare: 0,
  flows: [], twr: null, xirr: null, shocks: [],
})

describe('freedomProgress', () => {
  it('按本机总值算百分比，向下取到 0.1%，不出现金额', () => {
    const p = freedomProgress(ok(1_234_567))
    expect(p.status).toBe('ok')
    expect(p.text).toBe('账本里的资产已到 30.8% · 估值日 2026-12-18')
    expect(p.text).not.toMatch(/万|123/)
  })

  it('到达或超过目标封顶，估值过期时提示', () => {
    expect(freedomProgress(ok(4_000_000)).text).toBe('账本里的资产已到目标 · 估值日 2026-12-18')
    const over = freedomProgress(ok(5_000_000, true))
    expect(over.status === 'ok' && over.reached).toBe(true)
    expect(over.text).toContain('待核对')
  })

  it('99.96% 不会被四舍五入成 100%', () => {
    expect(freedomProgress(ok(3_998_400)).text).toContain('99.9%')
  })

  it('没有账本或估值不全时只给说明', () => {
    expect(freedomProgress({ status: 'empty' })).toEqual({ status: 'none', text: '这个浏览器里还没有收益账本，录入持仓后可以看进度' })
    expect(freedomProgress({ status: 'unvalued', reason: 'x' }).status).toBe('none')
    expect(freedomProgress({ status: 'broken', reason: 'x' }).status).toBe('none')
  })
})
