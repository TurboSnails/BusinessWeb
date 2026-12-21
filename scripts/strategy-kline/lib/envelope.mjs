// 策略 K 线公共库 · 数据外壳与体积统计。
// 写入一律经 scripts/lib/dataset-specs 的 writeDatasetFile（规则见 scripts/lib/dataset-specs/strategy-kline.mjs，frequency static）。
import fs from 'node:fs'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from '../../lib/dataset-specs.mjs'
import { readDatasetPayload } from '../../lib/dataset-envelope.mjs'
import { klineAsOf } from '../../lib/dataset-specs/strategy-kline.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const KLINE_DIR = path.join(ROOT, 'public/data/strategy-kline')

/**
 * 写一个 strategy-kline 文件。
 * @param {string} rel  相对 strategy-kline 目录，如 'l004-510300.json' 或 'bars/510300-xxxx.json'
 * @param {object} payload  StrategyTrack / BarSeries / KlineIndex 载荷
 * @param {{dir?: string, asOf?: string, sources?: Array<{id:string,url:string|null,fetchedAt:string|null}>, force?: boolean}} [opts]
 *   dir：输出根目录（测试写临时目录）；asOf 缺省从载荷推（对账末日 / 最后一根行情）
 * @returns {{file:string, rel:string, bytes:number, gzip:number, written:boolean}}
 */
export function writeKlineFile(rel, payload, { dir = KLINE_DIR, asOf, sources, force = true } = {}) {
  if (!/^(?:bars\/)?[a-z0-9][a-z0-9._-]*\.json$/.test(rel)) throw new Error(`strategy-kline 文件名不合规：${rel}`)
  const file = path.join(dir, rel)
  const overrides = {}
  const day = asOf ?? klineAsOf(payload)
  if (!day) throw new Error(`${rel}：推不出 asOf（给 opts.asOf 或让载荷带对账末日 / 行情）`)
  overrides.asOf = day
  if (sources?.length) overrides.source = sources
  const written = writeDatasetFile(file, payload, overrides, { force, key: `strategy-kline/${rel}` })
  return { file, rel, ...sizeOf(file), written }
}

/** 文件的原始与 gzip 字节数 */
export function sizeOf(file) {
  const buf = fs.readFileSync(file)
  return { bytes: buf.length, gzip: gzipSync(buf).length }
}

/** 读回一个 strategy-kline 文件的载荷（去外壳） */
export function readKlineFile(rel, dir = KLINE_DIR) {
  return readDatasetPayload(path.join(dir, rel), null)
}

/** 一行体积报告，供导出脚本打印 */
export const sizeLine = r => `${r.rel.padEnd(52)} ${String(r.bytes).padStart(8)} B  gzip ${String(r.gzip).padStart(7)} B`

/** 一个来源条目 */
export const source = (id, url = null, fetchedAt = null) => ({ id, url, fetchedAt })
