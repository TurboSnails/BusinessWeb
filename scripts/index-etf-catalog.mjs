// 从核实的一手公开材料构建小型关系目录；不会访问朋友服务或推断同名产品。
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { validateCatalog } from '../src/features/index-catalog/catalog.ts'
export { validateCatalog }

export async function buildCatalog() {
  const src = new URL('../data-raw/index-catalog/etf-evidence.json', import.meta.url)
  const dst = new URL('../public/data/index-etf-catalog.json', import.meta.url)
  const data = JSON.parse(await readFile(src, 'utf8'))
  const errors = validateCatalog(data)
  if (errors.length) throw new Error(errors.join('\n'))
  data.relations.sort((a, b) => a.code.localeCompare(b.code))
  // 统一外壳（inline，scripts/lib/dataset-specs/cycle-reference.mjs）：数据日 = 最近一次人工核验日 verifiedAt
  writeDatasetFile(fileURLToPath(dst), data)
  return data.relations.length
}
if (process.argv[1] === fileURLToPath(import.meta.url)) buildCatalog().then(n => console.log(`已生成 ${n} 条官方材料核验关系（未刷新披露日期）`)).catch(e => { console.error(e.message); process.exitCode = 1 })
