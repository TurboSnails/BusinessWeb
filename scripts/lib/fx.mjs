// 统一汇率表的脚本侧读取器：读 public/data/fx.json（带外壳），换算函数与前端共用 fx-core.mjs。
// 用法：
//   import { readFxTable, fxRate } from './lib/fx.mjs'
//   const fx = readFxTable()
//   fxRate(fx, 'RUB', 'USD')            // → { rate, date, sources, exact }
//   fxRate(fx, 'HKD', 'CNY', { date })  // 按中间价历史取不晚于 date 的那天
//   fxRateOn(fx, 'RUB', 'USD', date)    // 行情日 / 估值日用的汇率（无历史的币种只在最新值不晚于 date 时可用）
//   fxLagSessions(r.date, date)         // 汇率观测日落后 date 几个 A 股交易日（判断 stale）
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readDataset } from './dataset-envelope.mjs'
import { tradingDaysBetween } from './trading-calendar.mjs'

export * from './fx-core.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const FX_FILE = join(ROOT, 'public/data/fx.json')

/** 读汇率表：返回载荷（rates / pairs / history …）并带上外壳 meta；文件缺失时抛错（汇率缺失不能静默当 1） */
export function readFxTable(file = FX_FILE) {
  const { meta, data } = readDataset(file)
  if (!data?.rates?.USD) throw new Error(`${file} 不是汇率表（缺 rates.USD）`)
  return { ...data, meta }
}

/** 文件不存在时返回 null（调用方自己决定兜底，并在产物里写明）；文件存在但格式不对照常抛错 */
export function readFxTableIfPresent(file = FX_FILE) {
  return existsSync(file) ? readFxTable(file) : null
}

/**
 * 汇率观测日 rateDate 比使用日 date 落后几个 A 股交易日（中间价按银行间交易日公布，用 A 股日历近似）。
 * 0 = 这期间没有应有而缺失的新观测（含周末、假日取上一期）；≥ 1 = 汇率表没刷新到。
 */
export function fxLagSessions(rateDate, date) {
  return tradingDaysBetween('cn', rateDate, date)
}
