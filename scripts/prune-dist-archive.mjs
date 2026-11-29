#!/usr/bin/env node
// 构建后从 dist 删除研究存档（规则见 src/features/research/archive.ts）。仓库里的 public/ 不动：
// 数据脚本和测试仍读 public/，页面上的来源链接改指向 GitHub（src/features/research/archive.ts）。
import { readdirSync, rmSync, statSync, existsSync } from 'node:fs'
import { ARCHIVE_PREFIXES } from '../src/features/research/archive.ts'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const DIST = resolve(ROOT, 'dist')
const prefixes = ARCHIVE_PREFIXES

function size(path) {
  const stat = statSync(path)
  if (!stat.isDirectory()) return stat.size
  return readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0)
}

const researchDir = join(DIST, 'research')
if (!existsSync(researchDir)) { console.log('prune-dist-archive: dist/research 不存在，跳过'); process.exit(0) }
let removed = 0, bytes = 0
for (const name of readdirSync(researchDir)) {
  const rel = `research/${name}`
  if (!prefixes.some(prefix => rel.startsWith(prefix))) continue
  const full = join(researchDir, name)
  bytes += size(full)
  rmSync(full, { recursive: true, force: true })
  removed++
}
console.log(`prune-dist-archive: 移除 ${removed} 个存档目录，共 ${(bytes / 1024 / 1024).toFixed(1)} MB（仍在仓库 public/research）`)
