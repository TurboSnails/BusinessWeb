// 策略 K 线（public/data/strategy-kline/**）的外壳规则。
// 这些文件是冻结研究的一次性导出（由 scripts/strategy-kline/export-*.mjs 生成），之后不随每日行情更新，
// 所以 frequency static，巡检只核对外壳、不判过期。asOf 取该文件最后一个观测日（导出脚本以 overrides 给出，缺省从载荷推）。
// 载荷用 wrapped（{ ...外壳, data: 载荷 }）：BarSeries 自带 source / currency 键，inline 会与外壳字段同名冲突。
// 目录 index.json 由 scripts/strategy-kline/build-index.mjs 扫描生成；bars/*.json 是共享行情分片。
import { isoDay, src } from './common.mjs'

const SOURCE = [src('strategy-kline-export', 'scripts/strategy-kline', null)]

/** 载荷里最后一个观测日：对账末日 > 行情最后一根 > 目录里各条目的对账末日 */
export function klineAsOf(body) {
  const last = isoDay(body?.reconcile?.recomputed?.lastDay)
  if (last) return last
  const bars = body?.bars
  if (Array.isArray(bars) && bars.length) return isoDay(bars[bars.length - 1]?.[0])
  return isoDay(body?.asOf)
}

const klineSpec = indent => ({
  shape: 'wrapped', schemaVersion: 1, frequency: 'static', calendar: 'days', expectedLagDays: 0, currency: null, units: {}, indent,
  derive: body => ({ asOf: klineAsOf(body), source: SOURCE, status: 'complete' }),
})

export const exact = {
  'strategy-kline/index.json': klineSpec(2),
}

export const patterns = [
  [/^strategy-kline\/(?:bars\/)?[a-z0-9][a-z0-9._-]*\.json$/, klineSpec(0)],
]
