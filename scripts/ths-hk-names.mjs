#!/usr/bin/env node
// 补抓 A+H 股里 H 股的港股简称，写入 data-raw/ths-tab-hk-names.json（证券主数据用它给 H 股起名）。
// 默认只抓文件里还没有的代码（新上市的 A+H）；加 --all 全部重抓（港股改名时用）。
// 在同花顺页签工作流里排在 ths-hk.mjs 之后运行；抓不到就保留旧文件，退出码 0（不挡其他页签）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HK_NAMES_FILE, HK_NAMES_SOURCE, ahHCodes, mergeHkNames, parseHkNames } from './lib/hk-short-names.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (rel, fallback) => (existsSync(join(ROOT, rel)) ? JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) : fallback)

const all = process.argv.includes('--all')
const prev = readJson(HK_NAMES_FILE, { names: {} })
const codes = ahHCodes(readJson('public/data/ths-tab-hk.json', {}))
const todo = all ? codes : codes.filter(c => !prev.names?.[c])
if (!codes.length) { console.warn('[hk-names] A/H 溢价表没有 H 股代码，跳过'); process.exit(0) }
if (!todo.length) { console.log(`[hk-names] ${codes.length} 只 H 股都有港股简称，不用抓`); process.exit(0) }

const fetched = new Map()
for (let i = 0; i < todo.length; i += 60) {
  const batch = todo.slice(i, i + 60)
  try {
    const res = await fetch(`https://qt.gtimg.cn/q=${batch.map(c => `r_hk${c}`).join(',')}`, {
      headers: { referer: 'https://gu.qq.com/', 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    for (const [k, v] of parseHkNames(new TextDecoder('gbk').decode(await res.arrayBuffer()))) fetched.set(k, v)
  } catch (error) {
    console.warn(`[hk-names] 第 ${i / 60 + 1} 批抓取失败：${error.message}`)
  }
}

const missing = todo.filter(c => !fetched.has(c))
if (missing.length) console.warn(`[hk-names] 腾讯没返回名称：${missing.join(' ')}`)
const now = new Date().toISOString()
const { names, changed } = mergeHkNames(prev.names, fetched, now)
if (!changed) { console.log(`[hk-names] 名称没有变化（检查 ${todo.length} 只）`); process.exit(0) }
const out = { schemaVersion: 1, description: 'A+H 股里 H 股的港股中文简称；由 scripts/ths-hk-names.mjs 维护，证券主数据用它给不在研究池的 H 股起名。', source: HK_NAMES_SOURCE, updatedAt: now, names }
writeFileSync(join(ROOT, HK_NAMES_FILE), `${JSON.stringify(out, null, 2)}\n`)
console.log(`[hk-names] 已写入 ${Object.keys(names).length} 只（本次新增或更新 ${fetched.size} 只）`)
