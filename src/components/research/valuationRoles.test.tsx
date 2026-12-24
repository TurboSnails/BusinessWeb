import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CompanyValuation } from '../../features/company-valuation/model'
import type { ReportFreshness } from '../../features/signals/reportFreshness'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import { ReportFreshnessNotice, ValuationRolesPanel } from './HeaderStatus'
import { rolesWhy, valuationRoles } from './valuationRoles'
import type { HeaderScenarioBundle, PageScenarioSet } from './scenarioPrices'

afterEach(cleanup)

const point = (label: string, value: number) => ({ label, display: `$${value}`, parsed: { kind: 'point' as const, value, display: `$${value}` } })
const bundle = (over: Partial<HeaderScenarioBundle> = {}): HeaderScenarioBundle => ({
  source: 'valuation', title: '', triple: { base: point('基准', 200) }, price: 100, baseValue: 200, premiumLabel: '', sourceLabel: '综合估值 · 2026-12-21', ...over,
})
const usd = (value: number): ScenarioPrice => ({ status: 'ok', value, currency: 'USD' }) as ScenarioPrice
const page: PageScenarioSet = { source: 'research', label: '原研究情景 · 2026-09-30', scenarios: [{ name: '基准', price: usd(150) }] }
const valuation = { value: { low: 1, base: 200, high: 300, kind: 'undated', date: null } } as unknown as CompanyValuation
const research = { date: '2026-09-30', basis: 'research' as const }
const report = { date: '2026-11-17', period: 'FY2027Q3' }
const stale: ReportFreshness = { kind: 'stale', research, report }
const current: ReportFreshness = { kind: 'current', research: { ...research, date: '2026-12-01' }, report }
const dcf = { price: 46, current: 100, mos: -0.54, source: 'auto' as const, currency: 'USD', credibility: 'high' as const }

describe('valuationRoles', () => {
  it('财报后未更新：页首用的原研究排第一、标已过期；没有兑现日的综合估值仅参考；偏离过大的自动 DCF 不参与', () => {
    const roles = valuationRoles({ bundle: bundle(), valuation, page, price: 100, currency: 'USD', dcf, freshness: stale })
    expect(roles.map(r => [r.key, r.role])).toEqual([['research', 'expired'], ['valuation', 'reference'], ['dcf', 'excluded']])
    expect(roles[1].note).toContain('不能当作今天的合理价')
    expect(roles[0].note).toBe('没有纳入最近财报；只作参考，不计入信号方向')
    expect(roles[1].note).toContain('用前先核对')
    expect(roles.map(r => r.gap)).toEqual(['高于现价 50%', '高于现价 100%', '低于现价 54%'])
    expect(rolesWhy(roles)).toContain('不取平均')
    // 过期的原研究、不参与的自动 DCF 不拿来比差距
    expect(rolesWhy(roles)).not.toContain('先当作不知道')
  })
  it('研究不早于财报：原研究仅参考；数值与页首相同则不重复列', () => {
    const dated = { value: { ...valuation.value, kind: 'future', date: '2027-12-31' } } as unknown as CompanyValuation
    const run = (p: PageScenarioSet, v = dated) => valuationRoles({ bundle: bundle(), valuation: v, page: p, price: 100, currency: 'USD', freshness: current })
    expect(run(page).map(r => [r.key, r.role])).toEqual([['valuation', 'adopted'], ['research', 'reference']])
    // 综合估值没写哪年兑现：页首改用原研究
    expect(run(page, valuation).map(r => [r.key, r.role])).toEqual([['research', 'adopted'], ['valuation', 'reference']])
    expect(run({ ...page, scenarios: [{ name: '基准', price: usd(200) }] }).map(r => r.key)).toEqual(['valuation'])
  })
  it('在用的几套差一倍以上：写明先当作不知道；币种不同不比较', () => {
    const run = (over: object) => rolesWhy(valuationRoles({ bundle: bundle({ triple: { base: point('基准', 65) } }), valuation, page: { ...page, scenarios: [] }, price: 94, currency: 'USD', dcf: { ...dcf, price: 133, current: 94, mos: 0.42, ...over }, freshness: current }))
    expect(run({})).toContain('最高和最低差 2.0 倍，先当作不知道')
    expect(run({ price: 120 })).not.toContain('先当作不知道')
    expect(run({ currency: 'CNY' })).not.toContain('先当作不知道')
  })
  it('只有原研究时：未过期为当前采用，过期照实写；待核估值不写成采用', () => {
    const only = bundle({ source: 'research', triple: { base: point('基准', 150) }, sourceLabel: page.label })
    expect(valuationRoles({ bundle: only, page, price: 100, freshness: current })[0].role).toBe('adopted')
    expect(valuationRoles({ bundle: only, page, price: 100, freshness: stale })[0].role).toBe('expired')
    expect(valuationRoles({ bundle: bundle({ source: 'valuation-unreliable' }), page, price: 100, freshness: current }).map(r => [r.key, r.role])).toEqual([['research', 'adopted'], ['valuation', 'pending']])
  })
  it('专题笔记早于财报也算过期；没有任何估值时不显示面板', () => {
    const note = bundle({ source: 'note', sourceLabel: '专题笔记 · 2026-12-06' })
    const notePage: PageScenarioSet = { ...page, source: 'note' }
    expect(valuationRoles({ bundle: note, page: notePage, price: 100, freshness: { kind: 'note', research, report, noteDate: '2026-12-06' } }).map(r => r.role)).toEqual(['adopted'])
    expect(valuationRoles({ bundle: note, page: notePage, price: 100, freshness: stale })[0].role).toBe('expired')
    const { container } = render(<ValuationRolesPanel roles={[]} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('ReportFreshnessNotice', () => {
  it('未更新时写出是哪份财报没算进去（研究日在下方四格里）', () => {
    render(<ReportFreshnessNotice freshness={stale} status="ready" />)
    const text = screen.getByRole('status').textContent
    for (const part of ['财报后未更新', '2026-11-17（FY2027Q3）', '最新季']) expect(text).toContain(part)
  })
  it('缺日期写未知，不标未更新', () => {
    render(<ReportFreshnessNotice freshness={{ kind: 'unknown', report }} status="ready" />)
    expect(screen.getByRole('status').textContent).toContain('研究日未知')
    expect(screen.queryByText('财报后未更新')).toBeNull()
  })
})
