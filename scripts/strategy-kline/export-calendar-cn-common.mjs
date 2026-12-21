// L-096 A 股日历效应（sellmay、cny）的共用部分：只读调用原引擎导出（py/calendar_cn_dump.py），
// 在这里用 JS 独立重算日收益与净值，与引擎逐日核对，再与 results.json 冻结值对账。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { gzipSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBarSeries } from './lib/ohlc.mjs'
import { sizeOf } from './lib/envelope.mjs'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const RES_DIR = 'docs/research/calendar-cn-2026-11-30'
export const RESULTS = path.join(ROOT, RES_DIR, 'results.json')
export const PY = path.join(ROOT, 'research-py/.venv/bin/python')
export const DUMP_PY = path.join(ROOT, 'scripts/strategy-kline/py/calendar_cn_dump.py')
export const GZIP_LIMIT = 100 * 1024

export const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n
export const pct = (x, n = 2) => `${(x * 100).toFixed(n)}%`

export function loadDump() {
  if (!fs.existsSync(PY)) throw new Error(`缺少 ${path.relative(ROOT, PY)}，无法只读导出原引擎结果`)
  const out = execFileSync(PY, ['-I', DUMP_PY], { maxBuffer: 256 * 1024 * 1024, encoding: 'utf8', cwd: ROOT })
  return JSON.parse(out)
}

/** 日收益矩阵：R[s][a] = closes[a][s] / closes[a][s-1] − 1；R[0] = 0 */
export function returnsOf(dump) {
  const n = dump.cal.length
  return dump.assets.map(a => {
    const c = dump.closes[a]
    const r = new Array(n).fill(0)
    for (let i = 1; i < n; i++) r[i] = c[i] / c[i - 1] - 1
    return r
  })
}

/**
 * 与 run.py run() 同式：r_s = Σ w_s·R_s + (1 − Σ w_s)·cash_s − κ·Σ|w_s − w_{s−1}|；起点权重 [1,0,0]。
 * @param {number[][]} W  W[s] = 三资产权重（H00300、H00905、H00852），s = 1..N−1 作用于收益日 s
 */
export function runJs(dump, R, W) {
  const n = dump.cal.length
  const r = new Array(n).fill(0)
  let prev = [1, 0, 0]
  for (let s = 1; s < n; s++) {
    const w = W[s]
    let ret = 0, sum = 0, turn = 0
    for (let a = 0; a < 3; a++) { ret += w[a] * R[a][s]; sum += w[a]; turn += Math.abs(w[a] - prev[a]) }
    r[s] = ret + (1 - sum) * dump.cash[s] - dump.kappa * turn
    prev = w
  }
  return r
}

/** 日收益 → 净值（第 0 点 = CAL[0] 记 1） */
export const navOf = r => { const nav = [1]; for (let s = 1; s < r.length; s++) nav.push(nav[s - 1] * (1 + r[s])); return nav }

export const maxAbsDiff = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0)

/**
 * 行情分片：全收益指数收盘，shape=close（冻结输入只有收盘，不伪造 OHLC）。
 * 拼接序列没有单个冻结文件，所以另写可读取的冻结清单 scripts/strategy-kline/fixtures/<seriesId>.sources.json
 * （每个输入文件的路径与完整 sha256、拼接规则、最终序列的首末日与摘要），frozen.file 指向它。
 */
export function closeBars(dump, code, name) {
  const finalSha = createHash('sha256').update(JSON.stringify(dump.cal.map((d, i) => [d, dump.closes[code][i]]))).digest('hex')
  const seriesId = `${code.toLowerCase()}-tr-close-${finalSha.slice(0, 8)}`
  const manifest = {
    seriesId, code, name, builtBy: 'scripts/strategy-kline/export-calendar-cn-common.mjs',
    rule: `${RES_DIR}/run.py 拼接：inputs-clean（2004-12-31 至 2010-12-31）+ etf-volume L-018（2011 起，剔除伪交易日 2012/2016/2020/2024-01-01）+ etf-timing-lowvol 尾段（2026-11-26 至 11-27）；再剔除 2018-06-18；重叠段逐日断言相等`,
    inputs: Object.entries(dump.sha).map(([file, sha256]) => ({ file, sha256 })),
    series: { first: dump.cal[0], last: dump.cal.at(-1), rows: dump.cal.length, sha256: finalSha },
  }
  const manifestRel = `scripts/strategy-kline/fixtures/${seriesId}.sources.json`
  const text = JSON.stringify(manifest, null, 2) + '\n'
  fs.writeFileSync(path.join(ROOT, manifestRel), text)
  const rows = dump.cal.map((d, i) => [d, null, null, null, dump.closes[code][i]])
  return buildBarSeries({
    seriesId, code, name, currency: 'CNY', adjust: 'tr', freq: 'D', dp: 4, rows,
    source: `中证指数全收益收盘（${code}），由 ${RES_DIR}/run.py 拼接冻结输入并剔除伪交易日；输入清单与摘要见 ${manifestRel}；只有收盘，无开高低，退折线。`,
    frozen: { file: manifestRel, sha: createHash('sha256').update(text).digest('hex').slice(0, 12) },
  }).series
}

export function frozen() {
  return JSON.parse(fs.readFileSync(RESULTS))
}

/** 写出前的体积预检：按载荷 JSON 的 gzip 估算（外壳另加不到 1 KB，留 2 KB 余量） */
export function assertGzipBefore(items) {
  for (const [name, payload] of items) {
    const n = gzipSync(JSON.stringify(payload)).length
    if (n > GZIP_LIMIT - 2048) throw new Error(`${name} 预估 gzip ${n} B，接近或超过 ${GZIP_LIMIT} B，未写出`)
  }
}

export function assertGzip(rows) {
  for (const r of rows) if (r.gzip > GZIP_LIMIT) throw new Error(`${r.file} gzip ${r.gzip} B 超过 ${GZIP_LIMIT} B`)
}
export { sizeOf }
