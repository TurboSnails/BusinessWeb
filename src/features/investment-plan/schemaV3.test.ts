// PlanDocument v2 → v3：补 sector / holding；降级与旧 v2 解析器往返。
import { describe, expect, it } from 'vitest'
import { createEmptyPlan, type PlanDocument } from './types'
import {
  downgradePlanDocumentToV1,
  downgradePlanDocumentToV2,
  parsePlanDocument,
} from './validation'
import { parsePlanDocument as parseV2PlanDocument } from './validation.v2.fixture'

const NOW = '2026-11-14T12:00:00.000Z'
const mark = { value: { currency: 'CNY', amount: '1000.00' }, asOf: '2026-11-01', source: 'manual', verifiedAt: NOW }

function v2Raw(): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify(createEmptyPlan(NOW, 'plan-v2'))) as Record<string, unknown>
  const core = [
    {
      id: 'core-stock',
      label: '股票类',
      targetBps: 6000,
      relativeBandBps: 2500,
      mark,
      riskTags: ['股票'],
      exposure: { currency: 'CNY', market: 'cn' },
    },
  ]
  const research = [
    {
      id: 'research-1',
      label: '贵州茅台',
      mark,
      instrument: { market: 'cn', code: '600519' },
      candidateRef: { market: 'cn', code: '600519' },
      riskTags: [],
      exposure: { currency: null, market: null },
    },
  ]
  return {
    ...base,
    schemaVersion: 2,
    core,
    research,
    history: [
      {
        id: 'h1',
        scheduleId: null,
        scheduledDate: null,
        checkedAt: NOW,
        asOf: '2026-11-01',
        outcome: 'no-action',
        note: '',
        snapshot: {
          funding: { core: null, research: null, reserve: null, confirmedAt: null },
          core,
          coreTotalOnly: null,
          research,
          researchTotalOnly: null,
          reserve: { value: null, asOf: null, source: 'manual', verifiedAt: null },
        },
      },
    ],
  }
}

describe('PlanDocument v2 → v3', () => {
  it('v2 原文升级为 v3：补 sector:null 与 holding:null，保留原 exposure', () => {
    const r = parsePlanDocument(v2Raw())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.schemaVersion).toBe(3)
    expect(r.value.core[0].exposure).toEqual({ currency: 'CNY', market: 'cn', sector: null })
    expect(r.value.core[0].holding).toBeNull()
    expect(r.value.research[0].holding).toBeNull()
    expect(r.value.history[0].snapshot.core[0].exposure.sector).toBeNull()
  })

  it('v2 行已有 holding / sector 视为未知字段拒绝', () => {
    const raw = v2Raw()
    ;(raw.core as Record<string, unknown>[])[0].holding = null
    expect(parsePlanDocument(raw).ok).toBe(false)
    const raw2 = v2Raw()
    ;((raw2.core as Record<string, unknown>[])[0].exposure as Record<string, unknown>).sector = null
    expect(parsePlanDocument(raw2).ok).toBe(false)
  })

  it('空 v3 新增字段可无损降到 v2，旧 v2 解析器能读', () => {
    const parsed = parsePlanDocument(v2Raw())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const down = downgradePlanDocumentToV2(parsed.value)
    expect(down.ok).toBe(true)
    if (!down.ok) return
    expect(down.value.schemaVersion).toBe(2)
    expect(JSON.stringify(down.value)).not.toContain('"sector"')
    expect(JSON.stringify(down.value)).not.toContain('"holding"')
    const old = parseV2PlanDocument(down.value)
    expect(old.ok).toBe(true)
    if (old.ok) {
      expect(old.value.schemaVersion).toBe(2)
      expect(old.value.core[0].exposure).toEqual({ currency: 'CNY', market: 'cn' })
    }
  })

  it('有行业或原币持仓时拒绝降到 v2，也不静默删字段', () => {
    const parsed = parsePlanDocument(v2Raw())
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const withSector = JSON.parse(JSON.stringify(parsed.value)) as PlanDocument
    withSector.core[0].exposure.sector = '消费'
    expect(downgradePlanDocumentToV2(withSector)).toEqual({ ok: false, reason: 'v3-only-data' })

    const withHolding = JSON.parse(JSON.stringify(parsed.value)) as PlanDocument
    withHolding.research[0].holding = {
      currency: 'CNY',
      amount: '1000.00',
      cost: '900.00',
      shares: '10',
      fx: null,
    }
    expect(downgradePlanDocumentToV2(withHolding)).toEqual({ ok: false, reason: 'v3-only-data' })
    expect(downgradePlanDocumentToV1(withHolding)).toEqual({ ok: false, reason: 'v3-only-data' })
  })

  it('外币 holding 必须带 fx；人民币不得带 fx', () => {
    const base = createEmptyPlan(NOW, 'plan-hold')
    const row = {
      id: 'core-1',
      label: '标普',
      targetBps: null,
      relativeBandBps: null,
      mark: { value: { currency: 'CNY', amount: '710.00' }, asOf: '2026-11-14', source: 'manual' as const, verifiedAt: NOW },
      riskTags: [],
      exposure: { currency: 'USD' as const, market: 'us' as const, sector: null },
      holding: {
        currency: 'USD' as const,
        amount: '100.00',
        cost: null,
        shares: null,
        fx: { rate: '7.10', asOf: '2026-11-14', source: 'cfets-ccpr' as const },
      },
    }
    expect(parsePlanDocument({ ...base, core: [row] }).ok).toBe(true)
    expect(parsePlanDocument({ ...base, core: [{ ...row, holding: { ...row.holding, fx: null } }] }).ok).toBe(false)
    expect(
      parsePlanDocument({
        ...base,
        core: [{ ...row, holding: { currency: 'CNY', amount: '1.00', cost: null, shares: null, fx: row.holding.fx } }],
      }).ok,
    ).toBe(false)
  })
})
