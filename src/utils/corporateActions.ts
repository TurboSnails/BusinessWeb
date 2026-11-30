// 公司行动表的前端读取：外壳、结构与新鲜度由 loadDataset 统一校验。
import { z } from 'zod'
import { securityId } from '../../scripts/lib/security-id.mjs'
import { splitFactor, type CorporateActionEntry } from '../../scripts/lib/corporate-actions.mjs'
import { loadDataset, type DatasetResult, type LoadDatasetOptions } from './dataJson'

export { splitFactor }
export type { CorporateActionEntry }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isoDateOrNull = z.union([z.string().regex(ISO_DATE), z.null()])
const entrySchema = z.object({
  ccy: z.string().nullable(),
  s: z.array(z.tuple([z.string().regex(ISO_DATE), z.number().positive(), z.number().positive()])),
  d: z.array(z.tuple([z.string().regex(ISO_DATE), z.number().positive()])),
  ttm: z.number().nonnegative().nullable(),
  /** 成功核对日；新证券首次失败可为 null */
  checkedAt: isoDateOrNull,
  lastSuccessfulAt: isoDateOrNull.optional(),
  attemptedAt: z.string().regex(ISO_DATE).optional(),
  err: z.string().optional(),
})

export const corporateActionsSchema = z.object({
  coverage: z.object({
    universe: z.number().int().nonnegative(),
    covered: z.number().int().nonnegative(),
    withSplits: z.number().int().nonnegative(),
    withDividends: z.number().int().nonnegative(),
    errors: z.number().int().nonnegative(),
    oldestCheck: z.string().regex(ISO_DATE).nullable(),
  }),
  securities: z.record(z.string(), entrySchema),
})

export type CorporateActionsPayload = z.infer<typeof corporateActionsSchema>

export function loadCorporateActions(options?: LoadDatasetOptions): Promise<DatasetResult<CorporateActionsPayload>> {
  return loadDataset('corporate-actions.json', corporateActionsSchema, options)
}

export function corporateActionFor(
  table: Pick<CorporateActionsPayload, 'securities'>,
  instrument: { market: string; code: string },
): CorporateActionEntry | null {
  const id = securityId(instrument)
  return id ? table.securities[id] ?? null : null
}
