// 给 public/data/etf-uptrend 下已导出的 JSON 补上 / 重算统一外壳（规则在 dataset-specs-cn-tabs.mjs）。
// Python 导出（scripts/etf_uptrend.py export）与轻量脚本写完载荷后调用；幂等。
// 用法：node scripts/etf-uptrend-wrap-envelope.mjs [public/data/etf-uptrend]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unwrapDataset } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'

const root = resolve(process.argv[2] || fileURLToPath(new URL('../public/data/etf-uptrend', import.meta.url)))
const rel = name => join('etf-uptrend', name)
const wrap = (name, payload) => {
  const file = join(root, name)
  // 规则按 etf-uptrend/ 下的相对路径找：root 可能是测试临时目录，路径里没有 etf-uptrend 这一级
  const written = writeDatasetFile(file, payload, {}, { key: rel(name).replace(/\\/g, '/') })
  console.log(`${written ? '已写' : '未变'} ${rel(name)}`)
}

for (const name of ['index.json', 'detail.json', 'reconstructed.json']) {
  const file = join(root, name)
  if (!existsSync(file)) continue
  wrap(name, unwrapDataset(JSON.parse(readFileSync(file, 'utf8'))).data)
}
const days = join(root, 'days')
if (existsSync(days)) {
  for (const name of readdirSync(days).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()) {
    wrap(join('days', name), unwrapDataset(JSON.parse(readFileSync(join(days, name), 'utf8'))).data)
  }
}
