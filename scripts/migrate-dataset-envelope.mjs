// 给已注册外壳规则（scripts/lib/dataset-specs.mjs）的 public/data 文件补上 / 重算外壳。幂等：已带外壳的先拆再包。
// 生产脚本平时会自己写外壳；这里用于首次迁移，或规则（单位、允许滞后）调整后统一重写。
// 用法：node scripts/migrate-dataset-envelope.mjs [--root DIR] [--check]
//   --check：只检查哪些已注册文件还没有外壳或外壳与规则不一致，不写文件；有问题时退出码 1。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { maxIsoDate, unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, specFor, writeDatasetFile } from './lib/dataset-specs.mjs'

const args = process.argv.slice(2)
const root = args.includes('--root') ? resolve(args[args.indexOf('--root') + 1]) : fileURLToPath(new URL('..', import.meta.url))
const check = args.includes('--check')
const dir = join(root, 'public/data')
const STATIC_KEYS = ['schemaVersion', 'frequency', 'calendar', 'expectedLagDays', 'currency']
const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'))

/** 需要跨文件信息的数据日：搜索索引取公司库行情日，综合策略取宏观攻守读数日 */
function overridesFor(name) {
  if (name === 'company-index.json') {
    return { asOf: maxIsoDate(['cn', 'hk', 'us', 'adr'].map(m => { try { return unwrapDataset(read(`${m}.json`)).meta?.asOf } catch { return null } })) }
  }
  if (name === 'combined-strategy.json') {
    try { return { asOf: read('macro-posture.json').current?.asOf ?? null } } catch { return { asOf: null } }
  }
  return {}
}

// 公司库先于搜索索引处理（索引的数据日取自它们）；etf-uptrend 子目录一并迁
const order = name => (name === 'company-index.json' ? 1 : name.startsWith('etf-uptrend/') ? 2 : 0)
const top = readdirSync(dir).filter(f => f.endsWith('.json') && specFor(f))
const uptrendDir = join(dir, 'etf-uptrend')
const uptrend = []
if (existsSync(uptrendDir)) {
  for (const name of ['index.json', 'detail.json', 'reconstructed.json']) {
    if (existsSync(join(uptrendDir, name))) uptrend.push(`etf-uptrend/${name}`)
  }
  const days = join(uptrendDir, 'days')
  if (existsSync(days)) {
    for (const name of readdirSync(days).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))) uptrend.push(`etf-uptrend/days/${name}`)
  }
}
const names = [...top, ...uptrend].sort((a, b) => order(a) - order(b) || a.localeCompare(b))
const problems = []
for (const name of names) {
  const file = join(dir, name)
  const raw = read(name)
  const { meta, data } = unwrapDataset(raw)
  const overrides = { ...overridesFor(name), ...(meta ? { generatedAt: meta.generatedAt } : {}) }
  if (check) {
    if (!meta) { problems.push(`${name}：没有外壳`); continue }
    // 只比规则里固定的字段；数据日、来源、完整度由生产脚本按当次运行写，不在这里比
    const expected = envelopeFor(name, data, overrides)
    const drift = STATIC_KEYS.filter(key => JSON.stringify(meta[key]) !== JSON.stringify(expected[key]))
    if (drift.length) problems.push(`${name}：${drift.join('、')} 与注册规则不一致（重跑本脚本）`)
    continue
  }
  const written = writeDatasetFile(file, data, overrides)
  console.log(`${written ? '已写' : '未变'} ${name}`)
}
if (check) {
  for (const p of problems) console.error(p)
  console.log(problems.length ? `${problems.length} 个文件需要处理` : `${names.length} 个已注册文件的外壳都与规则一致`)
  if (problems.length) process.exitCode = 1
}
