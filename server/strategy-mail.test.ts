import { describe, expect, it } from 'vitest'
import { composeStrategyMail } from './strategy-mail.js'
import type { StrategyEvent } from '../src/features/strategy-health/pushTypes.js'

const SITE = 'https://x.example/'
const base = { id: 'a/b', name: '策略<A>&"', asOf: '2026-12-17' }
const events: StrategyEvent[] = [
  { ...base, kind: 'failed', label: '前推样本不足' },
  { ...base, kind: 'behind', triggered: '2026-12-01', ended: null, triggerValue: -0.0312, current: -0.05, benchmark: '沪深300', anchor: '2026-11-01' },
  { ...base, kind: 'drawdown', triggered: '2026-10-01', ended: '2026-10-20', triggerValue: -0.0512, current: 0, benchmark: '自身前高', anchor: '2026-09-01' },
  { id: 'c', name: '策略C', asOf: '2026-12-16', kind: 'behind', triggered: '2026-12-02', ended: '2026-12-15', triggerValue: -0.04, current: 0, benchmark: '基准', anchor: '2026-11-01' },
]

describe('composeStrategyMail', () => {
  const m = composeStrategyMail(events, SITE, '2026-12-18')
  it('按策略归并并区分三类', () => {
    expect(m.subject).toBe('策略表现提醒 2026-12-18 前推不成立 1、表现预警 1、已解除 2（共 2 个策略）')
    expect(m.text.match(/■ /g)).toHaveLength(2)
    expect(m.text).toContain('【账本正式前推不成立】前推样本不足，结果日期 2026-12-17')
    expect(m.text).toContain('2026-12-01 触发，触发时 −3.12个百分点，最近 −5.00个百分点')
    expect(m.text).toContain('2026-10-01 触发，2026-10-20 解除，触发时 −5.12%')
    expect(m.text).toContain('观测 2026-12-17')
  })
  it('正式判定在前，每条结果日期独立，不重复前推不成立', () => {
    const f: StrategyEvent[] = [
      { id: 'a', name: 'A', asOf: '2026-12-10', kind: 'failed', label: '前推不成立，样本不足：差' },
      { id: 'a', name: 'A', asOf: '2026-12-16', kind: 'failed', label: '另一项未通过' },
      { id: 'a', name: 'A', asOf: '2026-12-17', kind: 'drawdown', triggered: '2026-12-01', ended: null, triggerValue: -0.06, current: -0.001, benchmark: '沪深300', anchor: '2026-11-01' },
    ]
    const r = composeStrategyMail([f[2], f[0], f[1]], SITE, '2026-12-18').text
    expect(r.indexOf('结果日期 2026-12-10')).toBeLessThan(r.indexOf('【触发表现预警】'))
    expect(r).toContain('样本不足，差，结果日期 2026-12-10')
    expect(r).toContain('另一项未通过，结果日期 2026-12-16')
    expect(r.match(/前推不成立/g)).toHaveLength(2)
    expect(r).toContain('仅提示复核')
    expect(r).toContain('正式结论看前推账本')
  })
  it('回撤对照自身前高，落后保留基准；标清幅度或持续时长触发', () => {
    expect(m.text).toContain('落后基准，幅度达到 3 个百分点，2026-12-01 触发')
    expect(m.text).toContain('对照沪深300，起算 2026-11-01')
    expect(m.text).toContain('回撤，幅度达到 5%')
    expect(m.text).toContain('对照自身前高，起算 2026-09-01')
    expect(m.text).not.toContain('对照自身前高，起算 2026-09-01，对照')
    expect(m.text).not.toContain('对照策略前高')
    const d = composeStrategyMail([{ ...base, kind: 'behind', triggered: '2026-12-01', ended: null, triggerValue: -0.01, current: -0.00004, benchmark: 'B', anchor: '2026-11-01' }], SITE, 'x').text
    expect(d).toContain('持续满 30 个自然日，触发时幅度未达 3 个百分点')
    expect(d).toContain('最近 不足 0.01个百分点')
  })
  it('正文无冒号分号', () => {
    expect(m.text.replace(/https?:\/\/\S+/g, '')).not.toMatch(/[：:；;]/)
  })
  it('解除不展示 current=0', () => {
    const r = composeStrategyMail([events[3]], SITE, '2026-12-18')
    expect(r.text).not.toContain('最近')
    expect(r.text).not.toContain('0.00')
  })
  it('链接与转义，主题不含原始名称', () => {
    expect(m.text).toContain('https://x.example/invest/strategy-health?strategy=a%2Fb#health-a%2Fb')
    expect(m.text).toContain('https://x.example/invest/strategy-health?view=recap#health-report')
    expect(m.text).toContain('请独立核查')
    expect(m.html).toContain('策略&lt;A&gt;&amp;&quot;')
    expect(m.html).not.toContain('<A>')
    expect(m.subject).not.toContain('策略<A>')
  })
})
