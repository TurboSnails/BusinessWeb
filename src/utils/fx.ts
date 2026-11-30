// 统一汇率表 public/data/fx.json 的前端读取（TODO 3.7）。换算算法与脚本共用 scripts/lib/fx-core.mjs：
//   rates[币种].cny = 1 单位该币种折合人民币；rate(from → to) = cny(from) ÷ cny(to)。
// 来源：人民币汇率中间价为主，欧洲央行参考汇率、Yahoo 报价补缺（每个币种自带 source，页面据此标注口径）。
import { z } from 'zod'
import { cnyPer, convertAmount, FX_SOURCES, fxRate, type FxRateResult, type FxTable } from '../../scripts/lib/fx-core.mjs'
import { loadDataset, type DatasetResult, type LoadDatasetOptions } from './dataJson'

export { cnyPer, convertAmount, FX_SOURCES, fxRate }
export type { FxRateResult, FxTable }

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export const fxTableSchema = z.object({
  base: z.literal('CNY'),
  date: z.string().regex(ISO_DATE).nullable(),
  rates: z.record(
    z.string().regex(/^[A-Z]{3}$/),
    z.object({
      cny: z.number().positive(),
      date: z.string().regex(ISO_DATE),
      source: z.enum(['cfets-ccpr', 'ecb', 'yahoo']),
      via: z.literal('USD').optional(),
    }),
  ),
  history: z
    .object({ dates: z.array(z.string().regex(ISO_DATE)), series: z.record(z.string(), z.array(z.number().nullable())) })
    .nullable()
    .optional(),
})

export type FxTablePayload = z.infer<typeof fxTableSchema>

/** 读汇率表（外壳校验 + 结构校验 + 新鲜度），失败抛 DatasetLoadError */
export function loadFxTable(options?: LoadDatasetOptions): Promise<DatasetResult<FxTablePayload>> {
  return loadDataset('fx.json', fxTableSchema, options)
}

/** 汇率来源的中文短名（页面注明口径用） */
export function fxSourceLabel(source: string): string {
  if (source === 'cfets-ccpr') return '人民币中间价'
  if (source === 'ecb') return '欧洲央行参考汇率'
  if (source === 'yahoo') return 'Yahoo 报价'
  return source
}
