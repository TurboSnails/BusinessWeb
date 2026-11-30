// 生成证券主数据 public/data/security-master.json（docs/TODO-投资工具优化.md 3.1）。
// 只读仓库内数据、不联网；输出不带时间戳，内容不变就不产生 diff。
// build-company-index.mjs（构建前、公司行情刷新后都会跑）结束时顺带调用，研究池变化后主数据随之更新。
//
// 用法：node scripts/build-security-master.mjs
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MASTER_FILE, buildSecurityMaster, loadMasterInputs, serializeMaster } from './lib/security-master.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function writeSecurityMaster(root = ROOT) {
  const doc = buildSecurityMaster(loadMasterInputs(root))
  const text = serializeMaster(doc)
  const file = join(root, MASTER_FILE)
  let prev = ''
  try { prev = await readFile(file, 'utf8') } catch { /* 首次生成 */ }
  const c = doc.counts
  const summary = `${c.total} 条（股票 ${c.stock}、指数 ${c.index}、研究池 ${c.researchPool}、A+H ${c.aPlusH}、有 ADS 比例 ${c.depositaryWithRatio}）`
  if (prev === text) console.log(`[security-master] 未变化：${summary}`)
  else {
    await writeFile(file, text)
    console.log(`[security-master] 已写入：${summary}，${(Buffer.byteLength(text) / 1024).toFixed(1)} KB`)
  }
  if (doc.unresolved.keys.length) console.warn(`[security-master] 无法解析的旧键：${doc.unresolved.keys.join(' ')}`)
  return doc
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await writeSecurityMaster()
