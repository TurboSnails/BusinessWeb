// 数据 B（L-069、L-117）的写出小函数：统一走数据 A 公共库 lib/envelope.mjs（writeDatasetFile，frequency static）。
import { writeKlineFile } from './lib/envelope.mjs'

/** rel：相对 public/data，如 'strategy-kline/l069-silver.json'；asOf 缺省从载荷推（月度文件需显式给月末日） */
export function emit(rel, payload, opts = {}) {
  const r = writeKlineFile(rel.replace(/^strategy-kline\//, ''), payload, opts)
  return { file: rel, bytes: r.bytes, gzip: r.gzip }
}
