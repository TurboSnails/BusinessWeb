import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import reliability from '../../../docs/research/reliability-audit-2026-12-05/results.json'
import { MONITOR_RECORDS } from '../strategy-lab/monitor/records'
import { PLAN, RANKING } from '../strategy-lab/data/strategy-ranking'
import {
  BEAR_RECORD, DOWNGRADE_NOTE, DOWNGRADE_RULES, MONTHLY_GAP_PP, SATELLITE_MAX_PCT, V22_DAILY, V22_RELIABILITY,
  changeTimeline, firstDecision, monthText,
} from './decision'

const root = resolve(__dirname, '../../..')
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf8')
const v22 = RANKING.find(r => r.id === 'v22')

describe('决定页读数：写在研究文字里的数字和出处逐字一致', () => {
  it('按月差额来自 L-142，熊市次数来自综合排名，2015 年起按日差额来自 L-157', () => {
    expect(read('docs/research/objective-rescore-2026-12-06/RESULTS.md')).toContain(`月末成交）约少 ${MONTHLY_GAP_PP} 个百分点`)
    expect(v22?.verdict).toContain(`历史 ${BEAR_RECORD.events} 次熊市有效 ${BEAR_RECORD.effective} 次`)
    const { cagr, benchmark, d_cagr } = V22_DAILY.since2015
    expect(d_cagr).toBeCloseTo(cagr - benchmark, 6)
    expect(d_cagr).toBe(-0.036593)
  })

  it('卫星上限 5% 来自示例组合', () => {
    expect(PLAN.rows.find(r => r.part === '卫星')?.share).toContain(`${SATELLITE_MAX_PCT}%`)
  })

  it('可信度读 L-128 复核结果：v2.2 低、DSR 0.26', () => {
    expect(V22_RELIABILITY.rating).toBe((reliability as { annotations: Record<string, { rating: string }> }).annotations['L-007'].rating)
    expect(V22_RELIABILITY.rating).toBe('低')
    expect(V22_RELIABILITY.dsr?.toFixed(2)).toBe('0.26')
  })
})

describe('什么时候会变：时间线', () => {
  const items = changeTimeline()

  it('日期读监控记录里第一个要判的复核，跳过「只描述、不判定」', () => {
    const byLedger = Object.fromEntries(items.map(i => [i.ledger, i.date]))
    expect(byLedger).toEqual({
      'L-038 / L-043': '2027-12',
      'L-044': '2027-01',
      'L-039': '2029-12-01',
      'L-086': '2029-12',
      'L-093': '2029-12-03',
      'L-141': '2030-01',
      'L-138': '2030-01',
      'L-007 / L-107': '2031-11',
    })
    for (const item of items.filter(i => i.ledger !== 'L-044')) {
      expect(item.source).not.toMatch(/不判定|只描述/)
    }
    const refill = MONITOR_RECORDS.find(r => r.id === 'refill-l086')
    expect(refill && firstDecision(refill)?.date).toBe('2029-12')
  })

  it('按日期排序；每项一句「到时会决定什么」', () => {
    const dates = items.map(i => i.date)
    expect([...dates].sort((a, b) => a.localeCompare(b))).toEqual(dates)
    for (const item of items) expect(item.decides.length).toBeGreaterThan(8)
  })

  it('每项的编号和监控记录的登记号对得上；L-044 的日期抄登记簿', () => {
    for (const [recordId, ledger] of [
      ['factorlab-cn', 'L-038'], ['refill-l086', 'L-086'], ['crypto-l039', 'L-039'], ['cbond-l093', 'L-093'],
      ['l077k2-l141', 'L-141'], ['turb-mf-l138', 'L-138'], ['macro-posture', 'L-007'],
    ] as const) {
      expect(MONITOR_RECORDS.find(r => r.id === recordId)?.ledger).toContain(ledger)
    }
    const row = read('docs/research/LEDGER.md').split('\n').find(l => l.startsWith('| L-044 |')) ?? ''
    expect(row).toContain('计划 2027-01 预注册')
  })

  it('monthText', () => {
    expect(monthText('2029-12-03')).toBe('2029 年 12 月')
    expect(monthText('2027-01')).toBe('2027 年 1 月')
  })
})

describe('降级条件：人话版和 L-107 冻结的 SPEC 一致', () => {
  it('门槛数字都能在 SPEC 第 3 节找到', () => {
    const spec = read('docs/research/forward-review-2026-11-30/SPEC.md')
    expect(spec).toContain('跌幅 ≥ 25%')
    expect(spec).toContain('股票比例 ≤ 50%')
    expect(spec).toContain('2031-11')
    expect(spec).toContain('超过 1.0 个百分点')
    expect(spec).toContain('浅 3 个百分点以上')
    expect(spec).toContain('约三成')
    const ledger = read('docs/research/LEDGER.md').split('\n').find(l => l.startsWith('| L-107 |')) ?? ''
    expect(ledger).toContain('< 5 为失败')
    expect(DOWNGRADE_RULES.join('')).toMatch(/25%.*50%.*20%.*5 个百分点.*2031 年 11 月.*1 个百分点.*3 个百分点/)
    expect(DOWNGRADE_NOTE).toContain('约三成')
  })
})
