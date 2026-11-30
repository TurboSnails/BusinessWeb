// 生成证券主数据 public/data/security-master.json（docs/TODO-投资工具优化.md 3.1）。
// 只读仓库内数据、不联网；带统一外壳（inline，数据日 = 名称与别名所取的最新一批行情目录日期，
// 规则见 scripts/lib/dataset-specs/cycle-reference.mjs），除生成时间外内容不变就不动文件、不产生 diff。
// build-company-index.mjs（构建前、公司行情刷新后都会跑）结束时顺带调用，研究池变化后主数据随之更新。
//
// 用法：node scripts/build-security-master.mjs
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MASTER_FILE, buildSecurityMaster, loadMasterInputs } from './lib/security-master.mjs'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export async function writeSecurityMaster(root = ROOT) {
  const doc = buildSecurityMaster(loadMasterInputs(root))
  const file = join(root, MASTER_FILE)
  const c = doc.counts
  const summary = `${c.total} 条（股票 ${c.stock}、指数 ${c.index}、研究池 ${c.researchPool}、A+H ${c.aPlusH}、有 ADS 比例 ${c.depositaryWithRatio}）`
  // root 可能是测试用的临时仓库，按发布文件名取外壳规则
  const key = 'security-master.json'
  const written = writeDataset(file, envelopeFor(key, doc), { serialize: env => serializeDataset(key, env) })
  console.log(`[security-master] ${written ? '已写入' : '未变化'}：${summary}`)
  if (doc.unresolved.keys.length) console.warn(`[security-master] 无法解析的旧键：${doc.unresolved.keys.join(' ')}`)
  return doc
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await writeSecurityMaster()
