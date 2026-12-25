import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CompanyDetailHeaderOnly, { CompanyValuationBasis, type CompanyDetailHeaderProps } from './CompanyDetailHeader'
import { resolveHeaderScenarioBundle } from './scenarioPrices'
import { noteOverrideFor, noteOverrideKeys, noteRecord } from '../../data/noteOverrides'
import { companySignals } from '../../features/signals/companySignals'
import type { CompanyValuation } from '../../features/company-valuation/model'

afterEach(cleanup)

/** 来源标题、折溢价与披露小字移到估值标签首节「几套估值怎么看」，与重点块一起渲染 */
const CompanyDetailHeader = (p: CompanyDetailHeaderProps): JSX.Element => <><CompanyDetailHeaderOnly {...p} /><CompanyValuationBasis {...p} /></>

/** 2026-12-04 中芯 H 综合估值记录的关键字段（public/data/company-valuations/hk.json） */
const smicComposite = (): CompanyValuation => ({
  key: 'hk:00981', market: 'hk', code: '00981', name: '中芯国际', currency: 'HKD', asOf: '2026-12-04', status: 'conditional',
  price: { value: 50.85, date: '2026-12-04', currency: 'HKD', source: 'snap-quote' },
  value: { low: 22.77, base: 30.37, high: 37.96, kind: 'undated', date: null, primaryMethod: 'PE' },
  methods: [
    { name: 'PE', applicable: true, reason: 'x', formula: '', inputs: { epsForward: 1.8978194, epsTrailingTwelveMonths: 1.02 }, values: [22.77, 30.37, 37.96], sourceIds: ['snap-quote'] },
    { name: 'PEG', applicable: false, reason: 'x', formula: '', inputs: {}, values: null, sourceIds: [] },
    { name: 'PB', applicable: false, reason: 'x', formula: '', inputs: {}, values: null, sourceIds: [] },
  ],
  quality: 'q', pricing: 'p', expectations: 'e', risk: 'r', assumptions: [], missing: [],
  sources: [{ id: 'snap-quote', title: '行情', url: 'https://example.com', asOf: '2026-12-04' }],
  review: { mode: 'programmatic', by: 'batch', note: '条件初稿' },
})

describe('专题笔记覆盖查找表', () => {
  it('三个来源的覆盖都进了同一份表：港股、ADR、A 股', () => {
    const smic = noteRecord('hk', '00981')!
    expect(smic).toMatchObject({ rating: '条件关注', scenarios: [30.3, 63.2, 101.1], bar: '≤HK$41.3', currency: 'HKD', noteDate: '2026-12-06' })
    expect(noteOverrideFor('adr', 'ONC')).toMatchObject({ rating: '高质量不追价', scenarios: [209, 384, 570], bar: '≤US$267' })
    expect(noteOverrideFor('cn', '601689')).toMatchObject({ rating: '不追价', scenarios: [28.8, 43.5, 66.2], bar: '≤33.7 元' })
    // 百济 H：估值层（HK$ 情景）+ notes.py（评级）合并
    expect(noteOverrideFor('hk', '06160')).toMatchObject({ rating: '高质量不追价', scenarios: [125.1, 229.8, 341.1], bar: '≤HK$161' })
    expect(noteOverrideKeys().length).toBeGreaterThan(30)
  })

  it('笔记之后又按最新财报重算过的公司不再套笔记，只留档', () => {
    for (const [m, c] of [['hk', '00981'], ['cn', '688981'], ['cn', '603596'], ['cn', '300124']]) {
      expect(noteRecord(m, c)?.superseded, c).toMatch(/^2026-12-2[56]$/)
      expect(noteOverrideFor(m, c), c).toBeUndefined()
      expect(noteOverrideKeys()).not.toContain(`${m}:${c}`)
    }
  })

  it('A 股只给 H 股 / ADS 门槛的公司：本页不套笔记评级与情景', () => {
    const a = noteRecord('cn', '688981')!
    expect(a.rating).toBeNull()
    expect(a.scenarios).toBeNull()
    expect(a.scope).toContain('H 股 0981.HK')
  })

  it('每条有情景的覆盖：情景单调、门槛不高于基准', () => {
    for (const key of noteOverrideKeys()) {
      const [m, c] = key.split(':')
      const o = noteOverrideFor(m, c)!
      if (!o.scenarios) continue
      const [bear, base, bull] = o.scenarios
      expect(bear <= base && base <= bull, key).toBe(true)
      if (o.barValue !== null) expect(o.barValue, key).toBeLessThanOrEqual(base)
    }
  })
})

describe('情景价位卡按专题笔记', () => {
  it('中芯 H：综合估值 22.77 / 30.37 / 37.96 被笔记 30.3 / 63.2 / 101.1 覆盖，原结果小字披露', () => {
    const bundle = resolveHeaderScenarioBundle({
      valuation: smicComposite(), price: 50.85, currency: 'HKD', note: noteRecord('hk', '00981'), companyRating: '条件关注',
    })
    expect(bundle.source).toBe('note')
    expect(bundle.title).toBe('情景价位 · 专题笔记 2026-12-06（评级 条件关注，2:1 研究门槛 ≤HK$41.3）')
    expect([bundle.triple.bear?.display, bundle.triple.base?.display, bundle.triple.bull?.display]).toEqual(['HK$30.3', 'HK$63.2', 'HK$101.1'])
    expect(bundle.baseValue).toBe(63.2)
    expect(bundle.premiumLabel).toBe('现价低于基准情景价 19.5%')
    expect(bundle.sourceLabel).toBe('专题笔记 · 2026-12-06')
    expect(bundle.noteLines).toEqual(['原综合估值（条件初稿，方法 PE，2026-12-04）：低 / 基准 / 高 HK$22.77 / HK$30.37 / HK$37.96，已由专题笔记覆盖，不用于本卡'])
  })

  it('公司库评级与笔记不同：卡内写明', () => {
    const bundle = resolveHeaderScenarioBundle({ price: 30, currency: 'CNY', note: noteOverrideFor('cn', '688019'), companyRating: '观察' })
    expect(bundle.noteLines).toContain('公司库评级「观察」，本页按专题笔记评级')
  })

  it('笔记不估值：不画刻度，写明原因', () => {
    const bundle = resolveHeaderScenarioBundle({ price: 80, currency: 'CNY', note: noteOverrideFor('cn', '603728'), companyRating: '观察' })
    expect(bundle.source).toBe('note')
    expect(bundle.title).toBe('情景价位 · 专题笔记 2026-12-06（评级 回避，不给情景价）')
    expect(bundle.baseValue).toBeUndefined()
  })

  it('笔记评级只指 H 股的 A 股：原卡不变，加一行笔记口径', () => {
    const bundle = resolveHeaderScenarioBundle({ valuation: { ...smicComposite(), key: 'cn:688981', market: 'cn', code: '688981', currency: 'CNY', price: { value: 50.85, date: '2026-12-04', currency: 'CNY', source: 'snap-quote' } }, price: 50.85, currency: 'CNY', note: noteRecord('cn', '688981') })
    expect(bundle.source).toBe('valuation')
    expect(bundle.noteLines).toEqual(['专题笔记 2026-12-06：专题笔记评级「条件关注」与情景价只指 H 股 0981.HK，本页 A 股不套用'])
  })

  it('页面头部：评级、标题、三档与披露同屏', () => {
    render(
      <MemoryRouter>
        <CompanyDetailHeader
          market="hk" name="中芯国际" code="00981" sector="半导体" rating="条件关注" price={50.85} currency="HKD"
          valuation={smicComposite()} note={noteRecord('hk', '00981')} companyRating="条件关注"
          isCandidate={false} onToggleCandidate={vi.fn()} valuationHref="/v" dcfHref="/d" notesHref="/n" back={<span />}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText(/情景价位 · 专题笔记 2026-12-06（评级 条件关注，2:1 研究门槛 ≤HK\$41.3）/)).toBeTruthy()
    expect(screen.getByText('HK$63.2')).toBeTruthy()
    expect(screen.getByText('评级依据：专题笔记 · 2026-12-06')).toBeTruthy()
    expect(screen.getByText(/原综合估值（条件初稿，方法 PE，2026-12-04）/)).toBeTruthy()
    expect(screen.queryByText(/高于高档价/)).toBeNull()
  })
})

describe('几种算法比一比：本站的看法', () => {
  it('ONC：结论显示笔记评级「高质量不追价」，依据写明观察档与不追价，方向中性', () => {
    const s = companySignals({ rating: '高质量不追价', ratingNote: '专题笔记 2026-12-06', today: '2026-12-06' }).signals[0]
    expect(s.verdict).toBe('高质量不追价')
    expect(s.detail).toBe('专题笔记 2026-12-06；归入观察档，谨慎：不追价')
    expect(s.direction).toBe(0)
  })

  it('笔记评级本身是档位名：结论不变，依据带来源', () => {
    const s = companySignals({ rating: '观察', ratingNote: '专题笔记 2026-12-06', today: '2026-12-06' }).signals[0]
    expect(s.verdict).toBe('观察')
    expect(s.detail).toBe('观察（专题笔记 2026-12-06）')
  })

  it('非笔记来源保持原样', () => {
    const s = companySignals({ rating: '高质量不追价', today: '2026-12-06' }).signals[0]
    expect(s.verdict).toBe('观察')
    expect(s.detail).toBe('高质量不追价')
  })
})
