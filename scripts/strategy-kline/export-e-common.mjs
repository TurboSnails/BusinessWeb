// 第二批数据 E（l093、l042、l098）三个导出脚本共用的小函数。公共库 lib/ 归 manager，这里只放本批私有的东西。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const PYTHON = path.join(ROOT, 'research-py/.venv/bin/python')
export const sha12 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12)
export const rel = file => path.relative(ROOT, file)
export const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n
export const pct = (x, n = 2) => `${(x * 100).toFixed(n)}%`
export const spct = (x, n = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(n)}%`

/** 跑只读 Python 导出脚本，返回 stdout 解析后的 JSON。-I 隔离环境、-B 不写 pycache，保证研究目录不被写入。 */
export function runPython(script) {
  if (!fs.existsSync(PYTHON)) throw new Error(`缺 ${rel(PYTHON)}（pandas 环境），无法重算研究引擎`)
  const out = execFileSync(PYTHON, ['-I', '-B', script], { cwd: ROOT, maxBuffer: 1 << 29, encoding: 'utf8' })
  return JSON.parse(out)
}

/** 日度日期的下一个日历日之外，月度 YYYY-MM 的前一个月 */
export function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number)
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
}

export function monthEnd(m) {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
}

/** 严格的相对误差或绝对误差检查 */
export const near = (a, b, tol) => Math.abs(a - b) <= tol
