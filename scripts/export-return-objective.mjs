#!/usr/bin/env node
// 生成 src/data/return-objective.json（综合策略页与说明书「按收益目标的配置」用）。
// 用法：node scripts/export-return-objective.mjs          写文件
//       node scripts/export-return-objective.mjs --check  只核对是否与 results.json 一致（不一致退出码 1）
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { OUTPUT_PATH, RESULTS_PATH, buildReturnObjective, serialize } from './lib/return-objective.mjs'

const root = resolve(new URL('..', import.meta.url).pathname)
const raw = readFileSync(resolve(root, RESULTS_PATH), 'utf8')
const next = serialize(buildReturnObjective(raw))
const out = resolve(root, OUTPUT_PATH)

if (process.argv.includes('--check')) {
  let current = ''
  try { current = readFileSync(out, 'utf8') } catch { /* 缺文件按不一致处理 */ }
  if (current !== next) {
    process.stderr.write(`${OUTPUT_PATH} 与 ${RESULTS_PATH} 不一致，请运行 node scripts/export-return-objective.mjs\n`)
    process.exitCode = 1
  } else {
    process.stdout.write(`${OUTPUT_PATH} 已是最新\n`)
  }
} else {
  writeFileSync(out, next)
  process.stdout.write(`已写入 ${OUTPUT_PATH}\n`)
}
