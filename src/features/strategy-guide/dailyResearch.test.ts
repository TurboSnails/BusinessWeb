import { realRegistry } from '../research-registry/realRegistry.fixture'
import { describe, expect, it } from 'vitest'
import { tableFileFixture } from '../jixing-table/fixtures'
import { globalFixture } from '../jixing-global/fixtures'
import { BROAD_ETFS } from '../investment-plan/ownerPlanDomestic'
import { dailyRecommendations, needsUpdate, type Snapshots } from './daily'

const { rows } = realRegistry
const now = new Date('2026-11-18T12:00Z')
const date = '2026-11-18'
const meta = { asOf: date, generatedAt: '2026-11-18T10:00Z', schemaVersion: 2, status: 'complete',
  source: [{ id: 'test', url: null, fetchedAt: null }], frequency: 'daily', expectedLagDays: 3,
  calendar: 'cn', currency: null, units: {} }
const cnRow = { ...tableFileFixture.rows[1], code: 'H30269', date }
const dividend = { ...tableFileFixture, ...meta, rows: [cnRow] }
const hkFile = { ...globalFixture(), ...meta }
const history = Array.from({ length: 36 }, (_, i) =>
  [i === 35 ? date : new Date(Date.UTC(2023, 11 + i, 17)).toISOString().slice(0, 10), 5] as [string, number])
const hkRow = { ...hkFile.hk.rows.find(r => r.key === 'hshdyi')!, history, dy: 5, dyPct: 50, valPct: 50, state: '正常',
  window: { ...hkFile.hk.rows[0].window!, start: history[0][0], end: date, dyN: 36, n: 36 } }
const hk = { ...hkFile, hk: { ...hkFile.hk, rows: [hkRow] } }
const broad = { ...meta, hs300Bull: true, items: BROAD_ETFS.map(({ code, name }, i) => ({
  code, index: name, date, close: 5, holding: false,
  pending: i === 0 ? 'buy' : null, lastSignal: i === 0 ? { date, side: 'buy' } : null,
})) }
const data = { dividend, hk, broad, issuance: { ...meta, issues: [{ name: '示例转债', lotDate: date }] } }
function actions(input: Snapshots = data, registry = { rows, issue: '' }, clock = now) {
  return dailyRecommendations(input, clock, [], false, {}, registry)
}

describe('行动清单只在研究原有范围内显示依据', () => {
  it('四宽基的站点模拟与原研究分开，估值不会给探索项发补仓指令', () => {
    const { long } = actions()
    expect(long[1].state).toBe('模拟')
    expect(long[1].rule).toContain('不通过')
    expect(long[1].why).toMatch(/510880.*000922/)
    expect(long[1].why).toMatch(/下次开盘模拟买卖.*L-056.*买入按次日收盘，卖出按当日收盘/)
    expect(long[1].lines?.[0]).toContain('模拟')
    expect(long[2].state).toBe('只观察')
    expect(long[2].why).toMatch(/45.0%.*L-149.*L-152/)
    expect(long[2].action).not.toMatch(/补足|分批|新增|持有/)
    expect(long[5].state).toBe('核对')
    expect(long[5].why).toContain('股息率 5%')
  })
  it.each(['L-053','L-149','L-152','L-157','L-056','L-004','L-098','L-111'])('复核 %s 时只收紧相关策略', id => {
    const changed = rows.map(r => r.id === id ? { ...r, conclusion: r.conclusion + '更正' } : r)
    const { long } = actions(data, { rows: changed, issue: '' })
    for (const [index, dependencies] of [[1,[4,56,157]],[2,[53,149,152,157]],[5,[98,111,157]]] as const) {
      const affects = dependencies.some(n => n === Number(id.slice(2)))
      expect(needsUpdate(long[index])).toBe(affects)
      if (affects) {
        expect(long[index].why).toContain(id)
        expect(long[index].lines).toBeUndefined()
        expect(long[index].action).not.toContain('模拟买入')
      }
    }
  })
  it('刷新或登记中断时停用交易提示，保留缴款日和回购结算日期', () => {
    const { long, short } = actions(data, {rows, issue:'登记索引不完整'})
    expect(long[1].state).toBe('待更新')
    expect(long[2].why).toContain('登记索引不完整')
    expect(long[5].state).toBe('待更新')
    expect(short[2].action).toContain('计息')
    expect(short[2].action).not.toContain('午后')
    expect(short[3].action).toContain('缴款')
    expect(short[3].why).not.toContain('开盘卖出')
    expect(short[4].state).toBe('待更新')
    expect(dailyRecommendations(data, now).long[1].state).toBe('待更新')
  })
  it('拒绝空值转成零分位、状态矛盾、错用指标、重复行和不充分的历史', () => {
    for (const patch of [{ pePct: null }, { pe: 0 }, { pePct: '0.5' }, { status: 'high' }, { basis: 'pb' },
      { peHistory: { since:'2026-11-01', count: 18 } }, { carried: true }]) {
      expect(actions({ dividend: { ...dividend, rows: [{ ...cnRow, ...patch }] } }).long[2].state).toBe('待更新')
    }
    expect(actions({ dividend: { ...dividend, rows: [cnRow, cnRow] } }).long[2].state).toBe('待更新')
    for (const patch of [{ dy: -1 }, { dyPct: null }, { valPct: 40 }, { state: '高估' }, { estimated: true },
      { history: history.slice(1) }, { dyPct: 10, valPct: 90, state: '高估' }, { window: { ...hkRow.window, spliced:true } }]) {
      expect(actions({ hk: { ...hk, hk: { ...hk.hk, rows: [{ ...hkRow, ...patch }] } } }).long[5].state).toBe('待更新')
    }
    expect(actions({ hk: { ...hk, hk: { ...hk.hk, rows:[hkRow,hkRow] } } }).long[5].state).toBe('待更新')
  })
  it('生成时间也要在相应市场收盘之后，旧日收盘不冒充本日', () => {
    const generatedAt = '2026-11-18T06:01:00Z'
    const early = actions({ dividend: { ...dividend, generatedAt }, hk: { ...hk, generatedAt } })
    for (const long of [early.long, actions(data, undefined, new Date('2026-11-19T10:00Z')).long]) {
      expect(long[2].state).toBe('待更新')
      expect(long[5].state).toBe('待更新')
    }
  })
})

describe('只模拟已知的收盘信号', () => {
  it('生成时还未收盘、最后信号在未来，或下一次开盘未公布时暂停', () => {
    const late = { date: '2026-11-19', side: 'buy' }
    for (const bad of [
      { ...broad, generatedAt: date + 'T06:59Z' }, { ...broad, calendar: 'us' },
      { ...broad, items: broad.items.map((r, i) => i === 2 ? { ...r, lastSignal: late } : r) },
    ]) expect(actions({ broad: bad }).long[1].state).toBe('待更新')
    const yearEnd = '2027-12-31'
    const unknown = { ...broad, asOf: yearEnd, generatedAt: yearEnd + 'T08:00Z',
      items: broad.items.map(i => ({ ...i, date:yearEnd, lastSignal:i.lastSignal && { ...i.lastSignal, date:yearEnd } })) }
    expect(actions({ broad: unknown }, undefined, new Date(yearEnd + 'T09:00Z')).long[1].state).toBe('待更新')
  })

  it('短线观察依据变化时，分别停用相关模拟、午后比价或首日卖出假设', () => {
    const revised = (id: string) => actions(data, {rows: rows.filter(r => r.id !== id), issue:''}).short
    const repo = revised('L-315')
    expect(repo[2].action).toContain('计息')
    expect(repo[2].action).not.toContain('午后')
    expect(repo[3].why).toContain('首日开盘卖出仅作模拟')
    const bond = revised('L-401')
    expect(bond[3].why).not.toContain('首日开盘卖出')
    expect(bond[3].action).toContain('缴款')
    expect(bond[2].action).toContain('午后')
    expect(revised('L-351')[4].why).toContain('L-351')
  })
})
