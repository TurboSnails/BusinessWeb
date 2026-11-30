import { describe, expect, it } from 'vitest'
import { LEGACY_CASHFLOW_KEY, LEGACY_KEYS } from '../invest-start/legacyPlan'
import {
  LEGACY_ALL_KEYS,
  confirmLegacyIntoExistingPlan,
  hasLegacyUserData,
  legacyAlreadyImported,
  legacyExportJson,
  planLegacyMerge,
  readLegacyUnmapped,
  type LegacyMergeId,
} from './legacyImport'
import { buildMigrationPreview } from './migration'
import { createPlanRepository, loadImportsReceipt, type StorageLike } from './repository'
import { createEmptyPlan, type PlanDocument } from './types'

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v
    },
    removeItem: k => {
      delete data[k]
    },
  }
}

const NOW = '2026-12-01T08:00:00.000Z'
const TODAY = '2026-12-01'
const j = (v: unknown) => JSON.stringify(v)

/** 旧页挂载时无条件写下的默认值：键存在但不算本人填写 */
const DEFAULTS = {
  [LEGACY_KEYS.total]: j('100'),
  [LEGACY_KEYS.split]: j({ base: '75', active: '20', reserve: '5' }),
  [LEGACY_KEYS.cap]: j('5'),
  [LEGACY_KEYS.holdings]: j([{ id: 'h1', name: 'A股宽基', role: 'r', target: '100', band: '25', amount: '' }]),
  [LEGACY_CASHFLOW_KEY]: j({ expense: '', reserve: '', yields: {} }),
  'plan2026:pretrade-log': j([]),
  'plan2026:checks': j({}),
  'plan2026:review-rows': j([{ id: 'c1', call: '示例判断', actual: '', verdict: '' }]),
  'plan2026:review-nums': j({}),
  'plan2026:review-lessons': j(''),
}

const FILLED = {
  ...DEFAULTS,
  [LEGACY_KEYS.total]: j('200'),
  [LEGACY_KEYS.split]: j({ base: '70', active: '20', reserve: '10' }),
  [LEGACY_KEYS.cap]: j('8'),
  [LEGACY_KEYS.holdings]: j([
    { id: 'h1', name: '沪深300', role: '底仓', target: '60', band: '25', amount: '84' },
    { id: 'h2', name: '短债', role: '底仓', target: '40', band: '25', amount: '56' },
    { id: 'h3', name: '空行', role: '', target: '', band: '', amount: '' },
  ]),
  [LEGACY_CASHFLOW_KEY]: j({ expense: '24', reserve: '20', yields: { 沪深300: '2.5' } }),
  'plan2026:pretrade-log': j([{ id: 't1', symbol: 'NVDA' }]),
  'plan2026:checks': j({ m1: true, m2: false }),
  'plan2026:review-rows': j([{ id: 'c1', call: '示例判断', actual: '没发生', verdict: '错' }]),
  'plan2026:review-lessons': j('少预测'),
}

describe('旧页记录识别', () => {
  it('只有默认值时不算本人数据，也没有对不上的项', () => {
    const s = memoryStorage(DEFAULTS)
    expect(hasLegacyUserData(s)).toBe(false)
    expect(readLegacyUnmapped(s)).toEqual([])
    expect(hasLegacyUserData(memoryStorage())).toBe(false)
  })

  it('列出对不上的项：交易前检查、日历勾选、年度复盘、股息率', () => {
    const s = memoryStorage(FILLED)
    expect(hasLegacyUserData(s)).toBe(true)
    const keys = readLegacyUnmapped(s).map(u => u.label)
    expect(keys).toEqual(['交易前检查单与冷静期', '日历页签的例行事务勾选', '年度复盘', '现金流工具的股息率'])
  })

  it('只有复盘或只有现金流开支也算本人数据', () => {
    expect(hasLegacyUserData(memoryStorage({ ...DEFAULTS, 'plan2026:review-lessons': j('x') }))).toBe(true)
    expect(hasLegacyUserData(memoryStorage({ ...DEFAULTS, [LEGACY_CASHFLOW_KEY]: j({ expense: '12', reserve: '', yields: {} }) }))).toBe(true)
  })

  it('下载原文逐键原样保留', () => {
    const s = memoryStorage(FILLED)
    const out = JSON.parse(legacyExportJson(s, NOW)) as { keys: Record<string, string | null> }
    expect(Object.keys(out.keys)).toEqual([...LEGACY_ALL_KEYS])
    for (const k of LEGACY_ALL_KEYS) expect(out.keys[k]).toBe(s.data[k] ?? null)
  })
})

describe('复制进已有计划', () => {
  const ALL: ReadonlySet<LegacyMergeId> = new Set(['budgets', 'cap', 'holdings', 'expense', 'reserve'])

  async function setup(initial: Record<string, string>, doc: PlanDocument = createEmptyPlan(NOW, 'plan-1')) {
    const s = memoryStorage(initial)
    const repo = createPlanRepository({ storage: s, clock: () => NOW, idFactory: () => 'x', today: () => TODAY })
    const created = await repo.create(doc)
    expect(created.ok).toBe(true)
    return { s, repo }
  }

  it('空计划：全部能复制；旧页键逐字不变；写导入收据', async () => {
    const { s, repo } = await setup(FILLED)
    const before = Object.fromEntries(LEGACY_ALL_KEYS.map(k => [k, s.data[k]]))
    const preview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    const plan = planLegacyMerge(preview, repo.getSnapshot().document!)
    expect(plan.map(i => [i.id, i.status])).toEqual([
      ['budgets', 'import'],
      ['cap', 'import'],
      ['holdings', 'import'],
      ['expense', 'import'],
      ['reserve', 'import'],
    ])
    const r = await confirmLegacyIntoExistingPlan(preview, ALL, {
      storage: s,
      repository: repo,
      expectedLocalRevision: repo.getSnapshot().document!.localRevision,
      now: NOW,
      today: TODAY,
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.applied).toEqual(['budgets', 'cap', 'holdings', 'expense', 'reserve'])
    const doc = r.document
    expect(doc.funding.budgets.core?.amount).toBe('1400000.00')
    expect(doc.limits.singleStockCapBps).toBe(800)
    expect(doc.core.map(c => [c.label, c.mark.value?.amount, c.mark.source])).toEqual([
      ['沪深300', '840000.00', 'legacy'],
      ['短债', '560000.00', 'legacy'],
    ])
    expect(doc.funding.monthlyNecessaryExpense?.amount).toBe('20000.00')
    expect(doc.funding.reserveActual.value?.amount).toBe('200000.00')
    expect(doc.migration?.legacy?.imported).toBe(true)
    expect(Object.fromEntries(LEGACY_ALL_KEYS.map(k => [k, s.data[k]]))).toEqual(before)
    expect(legacyAlreadyImported(s)).toBe(true)
    expect(loadImportsReceipt(s)).toEqual({
      schemaVersion: 1,
      legacyConsumed: true,
      startConsumed: false,
      legacySections: ['budgets', 'cap', 'holdings', 'expense', 'reserve'],
    })
  })

  it('已有内容的项不覆盖，只填空着的', async () => {
    const base = createEmptyPlan(NOW, 'plan-2')
    const doc: PlanDocument = {
      ...base,
      limits: { ...base.limits, singleStockCapBps: 300 },
      core: [
        {
          id: 'core-a',
          label: '本页已有',
          targetBps: null,
          relativeBandBps: null,
          mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
          riskTags: [],
          exposure: { currency: null, market: null, sector: null },
          holding: null,
        },
      ],
    }
    const { s, repo } = await setup(FILLED, doc)
    const preview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    const plan = new Map(planLegacyMerge(preview, repo.getSnapshot().document!).map(i => [i.id, i.status]))
    expect(plan.get('cap')).toBe('exists')
    expect(plan.get('holdings')).toBe('exists')
    const r = await confirmLegacyIntoExistingPlan(preview, ALL, {
      storage: s,
      repository: repo,
      expectedLocalRevision: repo.getSnapshot().document!.localRevision,
      now: NOW,
      today: TODAY,
    })
    expect(r.ok && r.applied).toEqual(['budgets', 'expense', 'reserve'])
    const after = repo.getSnapshot().document!
    expect(after.limits.singleStockCapBps).toBe(300)
    expect(after.core.map(c => c.label)).toEqual(['本页已有'])
  })

  it('旧页只有默认值：没有可复制项，不写计划', async () => {
    const { s, repo } = await setup(DEFAULTS)
    const rev = repo.getSnapshot().document!.localRevision
    const preview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    expect(planLegacyMerge(preview, repo.getSnapshot().document!).every(i => i.status === 'unavailable')).toBe(true)
    const r = await confirmLegacyIntoExistingPlan(preview, ALL, { storage: s, repository: repo, expectedLocalRevision: rev, now: NOW, today: TODAY })
    expect(r).toEqual({ ok: false, reason: 'nothing' })
    expect(repo.getSnapshot().document!.localRevision).toBe(rev)
  })

  it('预览后旧页记录变了：stale，不写', async () => {
    const { s, repo } = await setup(FILLED)
    const preview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    s.data[LEGACY_KEYS.cap] = j('9')
    const r = await confirmLegacyIntoExistingPlan(preview, ALL, {
      storage: s,
      repository: repo,
      expectedLocalRevision: repo.getSnapshot().document!.localRevision,
      now: NOW,
      today: TODAY,
    })
    expect(r).toEqual({ ok: false, reason: 'stale' })
    expect(repo.getSnapshot().document!.limits.singleStockCapBps).toBeNull()
  })

  it('只勾选部分项时只复制勾选的', async () => {
    const { s, repo } = await setup(FILLED)
    const preview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    const r = await confirmLegacyIntoExistingPlan(preview, new Set<LegacyMergeId>(['holdings']), {
      storage: s,
      repository: repo,
      expectedLocalRevision: repo.getSnapshot().document!.localRevision,
      now: NOW,
      today: TODAY,
    })
    expect(r.ok && r.applied).toEqual(['holdings'])
    expect(repo.getSnapshot().document!.funding.budgets.core).toBeNull()
    expect(legacyAlreadyImported(s)).toBe(false)
    expect(loadImportsReceipt(s)).toEqual({
      schemaVersion: 1,
      legacyConsumed: false,
      startConsumed: false,
      legacySections: ['holdings'],
    })

    const nextPreview = buildMigrationPreview(s, TODAY, { includeCashflow: true })
    const nextItems = new Map(planLegacyMerge(nextPreview, repo.getSnapshot().document!).map(i => [i.id, i.status]))
    expect(nextItems.get('holdings')).toBe('consumed')
    expect(nextItems.get('budgets')).toBe('import')

    const revision = repo.getSnapshot().document!.localRevision
    const duplicate = await confirmLegacyIntoExistingPlan(nextPreview, new Set<LegacyMergeId>(['holdings']), {
      storage: s,
      repository: repo,
      expectedLocalRevision: revision,
      now: NOW,
      today: TODAY,
    })
    expect(duplicate).toEqual({ ok: false, reason: 'nothing' })

    const patched = await repo.patch(revision, latest => ({
      ...latest,
      notifications: { ownerWeeklyEnabled: true },
    }))
    expect(patched.ok).toBe(true)
    expect(loadImportsReceipt(s)).toEqual({
      schemaVersion: 1,
      legacyConsumed: false,
      startConsumed: false,
      legacySections: ['holdings'],
    })
  })
})
