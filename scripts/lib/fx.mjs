// 统一汇率表的脚本侧读取器：读 public/data/fx.json（带外壳），换算函数与前端共用 fx-core.mjs。
// 用法：
//   import { readFxTable, fxRate } from './lib/fx.mjs'
//   const fx = readFxTable()
//   fxRate(fx, 'RUB', 'USD')            // → { rate, date, sources, exact }
//   fxRate(fx, 'HKD', 'CNY', { date })  // 按中间价历史取不晚于 date 的那天
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDataset } from './dataset-envelope.mjs'

export * from './fx-core.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const FX_FILE = join(ROOT, 'public/data/fx.json')

/** 读汇率表：返回载荷（rates / pairs / history …）并带上外壳 meta；文件缺失时抛错（汇率缺失不能静默当 1） */
export function readFxTable(file = FX_FILE) {
  const { meta, data } = readDataset(file)
  if (!data?.rates?.USD) throw new Error(`${file} 不是汇率表（缺 rates.USD）`)
  return { ...data, meta }
}
