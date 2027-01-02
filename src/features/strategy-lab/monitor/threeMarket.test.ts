import { describe, expect, it } from 'vitest'
import { allocations } from '../../strategy-health/allocations'
import { threeMarket } from './records'

const now = new Date('2027-02-15T00:00:00Z')
const vote = () => ({
  votes: { valuation: false, trend: true, liquidity: false, global: false },
  favorable: 3, share: 0.75, inputs: { tier: { status: 'official', value: 'neutral' } },
})
const ledger = () => ({
  ledger: 'L-117', since: '2026-12', missing: [] as { month: string; markedAt: string }[],
  rows: [{ month: '2026-12', frozenAt: '2027-01-01', markets: { A: vote(), H: vote() } }],
  returns: [{ month: '2027-01', signalMonth: '2026-12', signalStatus: 'frozen', fA: 0.75, fH: 0.75,
    weights: { us: 0.43, a: 0.27, h: 0.1575, cash: 0.1425 }, frozenAt: '2027-01-01', carryFrom: undefined as string | null | undefined }],
})
const evaluate = (data: unknown) => threeMarket.evaluate({ threeMarket: { data } }, now)

describe('L-117 成功冻结月', () => {
  it('38 个信号月中两个月缺失，顺延到第 36 个有效月仍待判定', () => {
    const data = ledger()
    const month = (offset: number) => new Date(Date.UTC(2026, 11 + offset, 1)).toISOString().slice(0, 7)
    data.rows = []
    data.returns = []
    for (let i = 0; i < 38; i++) {
      const signalMonth = month(i)
      const frozenAt = month(i + 1) + '-13'
      const target = { ...ledger().returns[0], month: month(i + 1), signalMonth, frozenAt }
      if (i === 0 || i === 21) {
        data.missing.push({ month: signalMonth, markedAt: frozenAt })
        data.returns.push({ ...target, signalStatus: 'missing', carryFrom: data.rows.at(-1)?.month ?? null,
          ...(i === 0 ? { fA: 1, fH: 1, weights: { us: 0.43, a: 0.36, h: 0.21, cash: 0 } } : {}) })
      } else {
        data.rows.push({ ...ledger().rows[0], month: signalMonth, frozenAt })
        data.returns.push(target)
      }
      const ev = threeMarket.evaluate({ threeMarket: { data } }, new Date(frozenAt))
      expect(ev.gauges[0].value).toBe(`${data.rows.length} 个月`)
      expect(ev.gauges[0].progress === 1).toBe(i === 37)
    }
    expect(threeMarket.verdict.kind).toBe('pending')
  })

  it('missing 仍按月记账，沿用上次权重，不增加独立信号数', () => {
    const data = ledger()
    data.missing.push({ month: '2027-01', markedAt: '2027-02-13' })
    data.returns.push({ ...data.returns[0], month: '2027-02', signalMonth: '2027-01',
      signalStatus: 'missing', carryFrom: '2026-12', frozenAt: '2027-02-13' })
    const ev = evaluate(data)
    expect(ev.gauges[0].value).toBe('1 个月')
    expect(ev.notes?.join('')).toContain('2027-01')
    expect(allocations('threeMarket', data, '2027-02-15').mode).toBe('restricted')
    data.returns[1].carryFrom = '2027-01'
    expect(evaluate(data).status).toBe('broken')
  })

  it.each<[string, (data: ReturnType<typeof ledger>) => void]>([
    ['同一行重复 36 次', d => { d.rows = Array(36).fill(d.rows[0]) }],
    ['同月既缺失又成功', d => { d.missing.push({ month: '2026-12', markedAt: '2027-01-15' }) }],
    ['跨月漏行', d => { d.rows[0].month = '2027-01' }],
    ['估算代替正式档', d => { d.rows[0].markets.A.inputs.tier.status = 'estimate' }],
    ['汇总票数与明细冲突', d => { d.rows[0].markets.H.votes.trend = false }],
    ['次月权重不符', d => { d.returns[0].weights.a = 0.36 }],
    ['缺少次月权重', d => { d.returns = [] }],
    ['月末未过就冻结', d => { d.rows[0].frozenAt = '2026-12-31' }],
    ['虚假冻结日', d => { d.rows[0].frozenAt = '2027-01-32' }],
    ['未来冻结日', d => { d.rows[0].frozenAt = '2027-02-20' }],
  ])('%s 时停止计算进度', (_, corrupt) => {
    const data = ledger()
    corrupt(data)
    const ev = evaluate(data)
    expect(ev.status).toBe('broken')
    expect(ev.gauges).toEqual([])
    expect(ev.latest).not.toContain('75%')
    expect(allocations('threeMarket', data, '2027-02-15').mode).toBe('invalid')
  })
})
