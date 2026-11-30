// 旧投资计划页（/investment-plan-2026，plan2026:*）→「我的计划」的逐项复制。
// 2026-12 起旧页改为作者示例、不再读写本机；用户以前存下的记录原样保留在本机，绝不改写或删除。
// 能对上的（三笔预算、单只上限、配置类别、年必要支出、备用金余额）走预览确认后复制；
// 对不上的（交易前检查记录、日历勾选、年度复盘、股息率）逐项列出，并可下载原文自存。
import { LEGACY_CASHFLOW_KEY, LEGACY_KEYS, readLegacyPlan } from '../invest-start/legacyPlan'
import { buildMigrationPreview, type MigrationPreview } from './migration'
import { bpsToPercent } from './money'
import type { LegacyImportSection, PlanRepository, StorageLike } from './repository'
import { LEGACY_IMPORT_SECTIONS, loadImportsReceipt, writeImportsReceipt } from './repository'
import type { Day, Instant, PlanDocument } from './types'

type ReadStorage = Pick<Storage, 'getItem'>

/** 旧页写过的全部键（复制与下载原文都只认这张表） */
export const LEGACY_ALL_KEYS = [
  LEGACY_KEYS.total,
  LEGACY_KEYS.split,
  LEGACY_KEYS.cap,
  LEGACY_KEYS.holdings,
  LEGACY_CASHFLOW_KEY,
  'plan2026:pretrade-log',
  'plan2026:checks',
  'plan2026:review-rows',
  'plan2026:review-nums',
  'plan2026:review-lessons',
] as const

/** 旧页「复制到我的计划」提示被本人隐藏（只是界面偏好，不是计划数据） */
export const LEGACY_DISMISS_KEY = 'businessweb:plan2026-import-dismissed:v1'

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v.trim() !== ''

function readJson(storage: ReadStorage | null, key: string): unknown {
  try {
    const raw = storage?.getItem(key)
    return raw == null ? undefined : (JSON.parse(raw) as unknown)
  } catch {
    return undefined
  }
}

export type LegacyUnmapped = { key: string; label: string; detail: string }

/** 旧页里有本人内容、但「我的计划」没有对应位置的部分 */
export function readLegacyUnmapped(storage: ReadStorage | null): LegacyUnmapped[] {
  const out: LegacyUnmapped[] = []
  const log = readJson(storage, 'plan2026:pretrade-log')
  if (Array.isArray(log) && log.length > 0) {
    out.push({
      key: 'plan2026:pretrade-log',
      label: '交易前检查单与冷静期',
      detail: `${log.length} 条登记。「我的计划」没有这一项；需要的话在候选池给对应公司写决策记录（为什么买、什么情况说明我错了、下次检查日）。`,
    })
  }
  const checks = readJson(storage, 'plan2026:checks')
  if (isObj(checks)) {
    const n = Object.values(checks).filter(v => v === true).length
    if (n > 0) out.push({ key: 'plan2026:checks', label: '日历页签的例行事务勾选', detail: `${n} 项已勾选。是按月的临时勾选，不带过去。` })
  }
  const rows = readJson(storage, 'plan2026:review-rows')
  const judged = Array.isArray(rows) ? rows.filter(r => isObj(r) && (nonEmpty(r.actual) || nonEmpty(r.verdict))).length : 0
  const nums = readJson(storage, 'plan2026:review-nums')
  const numCount = isObj(nums) ? Object.values(nums).filter(nonEmpty).length : 0
  const lessons = readJson(storage, 'plan2026:review-lessons')
  if (judged > 0 || numCount > 0 || nonEmpty(lessons)) {
    const parts = [judged ? `判断评分 ${judged} 条` : '', numCount ? `年度数字 ${numCount} 项` : '', nonEmpty(lessons) ? '「这一年学到什么」' : '']
    out.push({
      key: 'plan2026:review-*',
      label: '年度复盘',
      detail: `${parts.filter(Boolean).join('、')}。格式和「我的计划」的年度复盘不同，不自动搬；请下载原文后手抄到「检查记录与年度复盘」。`,
    })
  }
  const cash = readJson(storage, LEGACY_CASHFLOW_KEY)
  if (isObj(cash) && isObj(cash.yields)) {
    const n = Object.values(cash.yields).filter(nonEmpty).length
    if (n > 0) out.push({ key: `${LEGACY_CASHFLOW_KEY}.yields`, label: '现金流工具的股息率', detail: `${n} 项。是随时会变的市场数，不带过去。` })
  }
  return out
}

/** 这台设备上是否有本人在旧页填过的内容（等于旧页默认值的不算） */
export function hasLegacyUserData(storage: ReadStorage | null): boolean {
  const legacy = readLegacyPlan(storage)
  if (legacy.status === 'unconfirmed' || legacy.status === 'confirmed' || legacy.status === 'invalid') return true
  const cash = readJson(storage, LEGACY_CASHFLOW_KEY)
  if (isObj(cash) && (nonEmpty(cash.expense) || nonEmpty(cash.reserve))) return true
  return readLegacyUnmapped(storage).length > 0
}

/** 旧页全部原文（逐键原样字符串），供本人下载自存 */
export function legacyExportJson(storage: ReadStorage | null, now: Instant): string {
  const keys: Record<string, string | null> = {}
  for (const k of LEGACY_ALL_KEYS) {
    try {
      keys[k] = storage?.getItem(k) ?? null
    } catch {
      keys[k] = null
    }
  }
  return JSON.stringify({ kind: 'businessweb-plan2026-raw', exportedAt: now, keys }, null, 2)
}

export function hasLegacyRawRecord(storage: ReadStorage | null): boolean {
  if (!storage) return false
  for (const key of LEGACY_ALL_KEYS) {
    try {
      if (storage.getItem(key) !== null) return true
    } catch {
      return false
    }
  }
  return false
}

/** 仅聚合收据；界面是否仍可复制须看 legacySections。 */
export function legacyAlreadyImported(storage: StorageLike | null): boolean {
  const r = loadImportsReceipt(storage)
  return r !== 'missing' && r !== 'corrupt' && r !== 'unavailable' && r.legacyConsumed
}

// ── 复制进已有计划：只填本页计划还空着的项，已有的保留本页的，不覆盖 ──

export type LegacyMergeId = LegacyImportSection
export type LegacyMergeItem = {
  id: LegacyMergeId
  label: string
  status: 'import' | 'exists' | 'unavailable' | 'consumed'
  detail: string
}

const BUDGET_BLOCKED: Record<string, string> = {
  'total-is-default': '旧页参考总额还是示例默认值，没法当成你的预算',
  'split-is-default': '旧页分配比例还是示例默认值（75/20/5），没法当成你的预算',
  'total-missing': '旧页没有填参考总额',
  'split-missing': '旧页没有填分配比例',
  'total-invalid': '旧页参考总额无法识别',
}

const isBudgetEmpty = (doc: PlanDocument): boolean =>
  doc.funding.budgets.core === null && doc.funding.budgets.research === null && doc.funding.budgets.reserve === null
const isCoreEmpty = (doc: PlanDocument): boolean => doc.core.length === 0 && !doc.coreTotalOnly?.value

/** 每一项：能复制 / 本页已有（不覆盖）/ 旧页没有可用值 / 此前已复制 */
export function planLegacyMerge(preview: MigrationPreview, doc: PlanDocument): LegacyMergeItem[] {
  const items: LegacyMergeItem[] = []
  const receipt = preview.importsReceipt
  const consumed = new Set(
    receipt !== 'missing' && receipt !== 'corrupt' && receipt !== 'unavailable' ? receipt.legacySections : [],
  )
  const consumedItem = (id: LegacyMergeId, label: string): LegacyMergeItem => ({
    id,
    label,
    status: 'consumed',
    detail: '此前已复制，不会重复复制；旧页原文仍可下载',
  })
  const b = preview.candidates.budgets
  items.push(
    b
      ? consumed.has('budgets')
        ? consumedItem('budgets', '三笔预算')
        : isBudgetEmpty(doc)
          ? { id: 'budgets', label: '三笔预算', status: 'import', detail: `底仓 ${b.core.amount} / 主动 ${b.research.amount} / 备用金 ${b.reserve.amount} 元（总额 ${b.totalYuan.amount} 元按旧页比例拆分）` }
          : { id: 'budgets', label: '三笔预算', status: 'exists', detail: '本页计划已经填了预算，保留本页的' }
      : { id: 'budgets', label: '三笔预算', status: 'unavailable', detail: BUDGET_BLOCKED[preview.candidates.budgetsBlockedReason ?? ''] ?? '旧页没有可用的预算' },
  )
  const cap = preview.candidates.singleStockCapBps
  items.push(
    cap !== null
      ? consumed.has('cap')
        ? consumedItem('cap', '单只上限')
        : doc.limits.singleStockCapBps === null
          ? { id: 'cap', label: '单只上限', status: 'import', detail: `${bpsToPercent(cap)}%（复制后仍需在「家庭资金与三预算」里确认）` }
          : { id: 'cap', label: '单只上限', status: 'exists', detail: '本页计划已经填了单只上限，保留本页的' }
      : { id: 'cap', label: '单只上限', status: 'unavailable', detail: '旧页单只上限还是示例默认值或没有填' },
  )
  const holdings = preview.candidates.holdings
  const skipped = preview.candidates.holdingsSkipped.length
  const warnings = preview.candidates.holdingsWarnings
    .map(w => `第 ${w.index + 1} 行${w.field === 'target' ? '目标' : '阈值'}未转换`)
    .join('、')
  items.push(
    holdings.length
      ? consumed.has('holdings')
        ? consumedItem('holdings', '配置类别')
        : isCoreEmpty(doc)
          ? {
              id: 'holdings',
              label: '配置类别',
              status: 'import',
              detail: `${holdings.length} 行：${holdings.map(h => h.label).join('、')}。旧页没有估值日期，复制后显示「待核对」，「角色」列不带过去${skipped ? `；另有 ${skipped} 行金额为空或无法识别，跳过` : ''}${warnings ? `；${warnings}，对应字段留空，需手填` : ''}`,
            }
          : { id: 'holdings', label: '配置类别', status: 'exists', detail: '本页计划已经有配置类别（或底仓合计），不合并，避免重复' }
      : { id: 'holdings', label: '配置类别', status: 'unavailable', detail: '旧页配置表没有填金额（只有模板）' },
  )
  const expense = preview.cashflow.expense
  items.push(
    expense
      ? consumed.has('expense')
        ? consumedItem('expense', '月必要支出')
        : doc.funding.monthlyNecessaryExpense === null
          ? { id: 'expense', label: '月必要支出', status: 'import', detail: `年 ${expense.annualYuan.amount} 元 → 月 ${expense.monthlyYuan.amount} 元${expense.rounded ? '（有舍入）' : ''}` }
          : { id: 'expense', label: '月必要支出', status: 'exists', detail: '本页计划已经填了，保留本页的' }
      : { id: 'expense', label: '月必要支出', status: 'unavailable', detail: '旧页现金流工具没有填年必要开支' },
  )
  const reserve = preview.cashflow.reserve
  items.push(
    reserve
      ? consumed.has('reserve')
        ? consumedItem('reserve', '备用金实际余额')
        : doc.funding.reserveActual.value === null
          ? { id: 'reserve', label: '备用金实际余额', status: 'import', detail: `${reserve.value.amount} 元（无日期，复制后待核对；不改预算）` }
          : { id: 'reserve', label: '备用金实际余额', status: 'exists', detail: '本页计划已经填了，保留本页的' }
      : { id: 'reserve', label: '备用金实际余额', status: 'unavailable', detail: '旧页现金流工具没有填备用金' },
  )
  return items
}

/** 把选中的项写进 latest（在 patch 回调里调用，按最新文档重新判断是否还空着） */
export function applyLegacyMerge(latest: PlanDocument, preview: MigrationPreview, selected: ReadonlySet<LegacyMergeId>, now: Instant): { doc: PlanDocument; applied: LegacyMergeId[] } {
  const doc: PlanDocument = { ...latest, funding: { ...latest.funding }, limits: { ...latest.limits } }
  const applied: LegacyMergeId[] = []
  const plan = new Map(planLegacyMerge(preview, latest).map(i => [i.id, i.status]))
  const want = (id: LegacyMergeId): boolean => selected.has(id) && plan.get(id) === 'import'
  if (want('budgets') && preview.candidates.budgets) {
    const b = preview.candidates.budgets
    doc.funding.budgets = { core: b.core, research: b.research, reserve: b.reserve, confirmedAt: null }
    applied.push('budgets')
  }
  if (want('cap') && preview.candidates.singleStockCapBps !== null) {
    doc.limits.singleStockCapBps = preview.candidates.singleStockCapBps
    applied.push('cap')
  }
  if (want('holdings')) {
    doc.core = preview.candidates.holdings.map(h => ({ ...h, mark: { ...h.mark }, exposure: { ...h.exposure } }))
    doc.coreTotalOnly = null
    applied.push('holdings')
  }
  if (want('expense') && preview.cashflow.expense) {
    doc.funding.monthlyNecessaryExpense = preview.cashflow.expense.monthlyYuan
    doc.funding.legacyAnnualExpense = preview.cashflow.expense.annualYuan
    applied.push('expense')
  }
  if (want('reserve') && preview.cashflow.reserve) {
    doc.funding.reserveActual = { value: preview.cashflow.reserve.value, asOf: null, source: 'legacy', verifiedAt: null }
    applied.push('reserve')
  }
  if (applied.length) {
    doc.migration = {
      confirmedAt: now,
      legacy: { fingerprint: preview.legacy.fingerprint, imported: true },
      start: latest.migration?.start ?? null,
    }
  }
  return { doc, applied }
}

export type ConfirmLegacyMergeResult =
  | { ok: true; document: PlanDocument; persisted: boolean; receiptWritten: boolean; applied: LegacyMergeId[] }
  | { ok: false; reason: 'stale' | 'nothing' | 'patch-failed'; detail?: string }

/**
 * 已有计划显式复制旧页记录：写前重读旧页并比对指纹（变了就 stale、不写）；
 * 只填空着的项；成功且写入本机后记导入收据。旧页键只读。
 */
export async function confirmLegacyIntoExistingPlan(
  preview: MigrationPreview,
  selected: ReadonlySet<LegacyMergeId>,
  options: { storage: StorageLike | null; repository: PlanRepository; expectedLocalRevision: number; now: Instant; today: Day },
): Promise<ConfirmLegacyMergeResult> {
  const { storage, repository, expectedLocalRevision, now, today } = options
  const again = buildMigrationPreview(storage, today, { includeCashflow: true })
  if (again.combinedFingerprint !== preview.combinedFingerprint) return { ok: false, reason: 'stale' }
  const current = repository.getSnapshot().document
  if (!current || !applyLegacyMerge(current, again, selected, now).applied.length) return { ok: false, reason: 'nothing' }
  let applied: LegacyMergeId[] = []
  const patched = await repository.patch(expectedLocalRevision, latest => {
    const r = applyLegacyMerge(latest, again, selected, now)
    applied = r.applied
    return r.doc
  })
  if (!patched.ok) return { ok: false, reason: 'patch-failed', detail: patched.reason }
  if (!applied.length) return { ok: false, reason: 'nothing' }
  if (!patched.persisted) return { ok: true, document: patched.document, persisted: false, receiptWritten: false, applied }
  const existing = loadImportsReceipt(storage)
  const valid = existing !== 'missing' && existing !== 'corrupt' && existing !== 'unavailable' ? existing : null
  const legacySections = [...new Set([...(valid?.legacySections ?? []), ...applied])]
  const receiptWritten = writeImportsReceipt(storage, {
    schemaVersion: 1,
    legacyConsumed: LEGACY_IMPORT_SECTIONS.every(section => legacySections.includes(section)),
    startConsumed: valid?.startConsumed ?? false,
    legacySections,
  })
  return { ok: true, document: patched.document, persisted: true, receiptWritten, applied }
}
