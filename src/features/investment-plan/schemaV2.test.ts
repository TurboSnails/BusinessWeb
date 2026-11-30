// PlanDocument v1 → v2 升级：只补 exposure，不改任何已有值；v2 新字段严格校验。
import { describe, expect, it } from 'vitest'
import { createEmptyPlan, type PlanDocument } from './types'
import { parsePlanDocument } from './validation'

const NOW = '2026-11-14T12:00:00.000Z'
const mark = { value: { currency: 'CNY', amount: '1000.00' }, asOf: '2026-11-01', source: 'manual', verifiedAt: NOW }

/** 手写一份 v1 原文（不经过 v2 类型），模拟用户本机或云端已有的旧文档 */
function v1Raw(): Record<string, unknown> {
  const base = JSON.parse(JSON.stringify(createEmptyPlan(NOW, 'plan-v1'))) as Record<string, unknown>
  const core = [{ id: 'core-stock', label: '股票类', targetBps: 6000, relativeBandBps: 2500, mark, riskTags: ['股票'] }]
  const research = [
    {
      id: 'research-1',
      label: '贵州茅台',
      mark,
      instrument: { market: 'cn', code: '600519' },
      candidateRef: { market: 'cn', code: '600519' },
      riskTags: [],
    },
  ]
  return {
    ...base,
    schemaVersion: 1,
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

describe('PlanDocument v1 → v2', () => {
  it('v1 原文可解析，升级为 v2 并给每行补空 exposure（含检查记录快照）', () => {
    const raw = v1Raw()
    const r = parsePlanDocument(JSON.stringify(raw))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const doc = r.value
    expect(doc.schemaVersion).toBe(2)
    expect(doc.core[0].exposure).toEqual({ currency: null, market: null })
    expect(doc.research[0].exposure).toEqual({ currency: null, market: null })
    expect(doc.history[0].snapshot.core[0].exposure).toEqual({ currency: null, market: null })
    expect(doc.history[0].snapshot.research[0].exposure).toEqual({ currency: null, market: null })
  })

  it('升级无损：去掉新增的 exposure 后与 v1 原文逐字段相同', () => {
    const raw = v1Raw()
    const r = parsePlanDocument(raw)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const strip = (rows: { exposure?: unknown }[]) => rows.map(({ exposure: _e, ...rest }) => rest)
    const back = JSON.parse(JSON.stringify(r.value)) as PlanDocument & Record<string, unknown>
    const downgraded = {
      ...back,
      schemaVersion: 1,
      core: strip(back.core),
      research: strip(back.research),
      history: back.history.map(h => ({
        ...h,
        snapshot: { ...h.snapshot, core: strip(h.snapshot.core), research: strip(h.snapshot.research) },
      })),
    }
    expect(downgraded).toEqual(raw)
  })

  it('升级后的文档再解析结果不变（幂等），不会二次改写', () => {
    const first = parsePlanDocument(v1Raw())
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const second = parsePlanDocument(JSON.parse(JSON.stringify(first.value)))
    expect(second.ok).toBe(true)
    if (second.ok) expect(second.value).toEqual(first.value)
  })

  it('不修改传入的 v1 对象', () => {
    const raw = v1Raw()
    const before = JSON.stringify(raw)
    parsePlanDocument(raw)
    expect(JSON.stringify(raw)).toBe(before)
  })

  it('v1 行里出现 exposure 视为未知字段拒绝', () => {
    const raw = v1Raw()
    ;(raw.core as Record<string, unknown>[])[0].exposure = { currency: 'USD', market: 'us' }
    const r = parsePlanDocument(raw)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.issues[0]).toEqual({ path: 'core[0].exposure', code: 'unknown-field' })
  })

  it('v2 行缺 exposure 拒绝；非法币种 / 市场拒绝', () => {
    const doc = parsePlanDocument(v1Raw())
    expect(doc.ok).toBe(true)
    if (!doc.ok) return
    const v2 = JSON.parse(JSON.stringify(doc.value)) as Record<string, unknown> & { core: Record<string, unknown>[] }
    const { exposure: _e, ...noExposure } = v2.core[0]
    expect(parsePlanDocument({ ...v2, core: [noExposure] }).ok).toBe(false)
    expect(parsePlanDocument({ ...v2, core: [{ ...v2.core[0], exposure: { currency: 'JPY', market: null } }] }).ok).toBe(false)
    expect(parsePlanDocument({ ...v2, core: [{ ...v2.core[0], exposure: { currency: null, market: 'jp' } }] }).ok).toBe(false)
    expect(parsePlanDocument({ ...v2, core: [{ ...v2.core[0], exposure: { currency: 'XAU', market: 'other' } }] }).ok).toBe(true)
  })

  it('v2 研究持仓 candidateRef 接受候选池全部市场；instrument 仍只接受交易地', () => {
    const base = createEmptyPlan(NOW, 'plan-v2')
    const row = {
      id: 'research-1',
      label: '拼多多',
      mark: { value: null, asOf: null, source: 'manual' as const, verifiedAt: null },
      instrument: { market: 'us' as const, code: 'PDD' },
      candidateRef: { market: 'adr' as const, code: 'PDD' },
      riskTags: [],
      exposure: { currency: 'USD' as const, market: 'us' as const },
    }
    expect(parsePlanDocument({ ...base, research: [row] }).ok).toBe(true)
    expect(parsePlanDocument({ ...base, research: [{ ...row, candidateRef: { market: 'ndx', code: 'NVDA' } }] }).ok).toBe(true)
    expect(parsePlanDocument({ ...base, research: [{ ...row, instrument: { market: 'adr', code: 'PDD' } }] }).ok).toBe(false)
  })

  it('未知 schemaVersion 仍拒绝', () => {
    expect(parsePlanDocument({ ...v1Raw(), schemaVersion: 3 }).ok).toBe(false)
    expect(parsePlanDocument({ ...v1Raw(), schemaVersion: 0 }).ok).toBe(false)
  })
})
