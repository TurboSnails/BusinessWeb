import { describe, expect, it } from 'vitest'
import { parseScenarioPriceText as sp } from '../../data/scenarioPrice'
import { reconcileValuations } from './reconcile'
import { companyValuationSources, draftMatches } from './sources'

describe('companyValuationSources', () => {
  it('把研究估值、原研究情景、自动 DCF、本人 DCF、工作台、综合草稿收成对账输入', () => {
    const sources = companyValuationSources({
      company: { name: '微软', code: 'MSFT' },
      valuation: { currency: 'USD', asOf: '2026-11-27', status: 'conditional', value: { low: 500, base: 700, high: 800, primaryMethod: 'PE' } },
      scenarios: [
        { name: '悲观', price: sp('$400') },
        { name: '基准', price: sp('$600') },
        { name: '乐观', price: sp('$900') },
      ],
      scenariosAsOf: '原研究：2026-09-30',
      autoDcf: { status: 'ok', fair: 218, currency: 'USD', credibility: 'medium', priceDate: '2026-11-27' },
      dcfRecord: { price: 250, currency: 'USD', savedAt: '2026-10-01T12:00:00.000Z' },
      workbench: { low: 200, high: 300, currency: 'USD', createdAt: '2026-11-01T00:00:00.000Z' },
      draft: { company: 'MSFT', currency: 'USD', inputs: { scenarios: [{ price: '180' }, { price: '220' }, { price: '280' }] } },
    })
    expect(sources.map(s => s.kind)).toEqual([
      'research-valuation', 'research-scenarios', 'dcf-auto', 'dcf-record', 'valuation-workbench', 'comprehensive-draft',
    ])
    expect(sources.find(s => s.kind === 'research-scenarios')).toMatchObject({ base: 600, low: 400, high: 900, asOf: '2026-09-30' })
    expect(sources.find(s => s.kind === 'comprehensive-draft')?.base).toBe(220)
  })

  it('研究估值待核时仍列出但带 unreliable；草稿名对不上不算', () => {
    const sources = companyValuationSources({
      company: { name: '英伟达', code: 'NVDA' },
      valuation: { currency: 'USD', asOf: '2026-11-27', status: 'conditional', value: { low: 300, base: 465, high: 600 } },
      valuationUnreliable: '现价与基准相差过大',
      autoDcf: { status: 'financial', fair: null, currency: 'USD', credibility: null },
      draft: { company: 'AAPL', currency: 'USD', inputs: { scenarios: [{ price: '1' }, { price: '2' }, { price: '3' }] } },
    })
    expect(sources).toHaveLength(1)
    expect(sources[0].unreliable).toContain('现价与基准相差过大')
    const result = reconcileValuations(sources, { price: 150, currency: 'USD', today: '2026-11-30' })
    expect(result.summary).toContain('研究估值待核（现价与基准相差过大）')
    expect(result.summary).not.toContain('研究估值研究估值')
    expect(draftMatches({ company: '英伟达', currency: 'USD', inputs: { scenarios: [] as never } }, { name: '英伟达', code: 'NVDA' })).toBe(true)
  })
})
