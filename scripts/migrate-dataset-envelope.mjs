// 给已注册外壳规则（scripts/lib/dataset-specs.mjs）的 public/data 文件补上 / 重算外壳。幂等：已带外壳的先拆再包。
// 生产脚本平时会自己写外壳；这里用于首次迁移，或规则（单位、允许滞后）调整后统一重写。
// 用法：node scripts/migrate-dataset-envelope.mjs [--root DIR] [--check] [文件 ...]
//   --check：只检查哪些已注册文件还没有外壳或外壳与规则不一致，不写文件；有问题时退出码 1。
//   文件：只处理给出的文件（public/data 下的路径，可带子目录）。Python 生产脚本写完旧格式载荷后用它补外壳
//         （scripts/dataset_envelope.py 的 wrap_with_node）；内容没变时保留原 generatedAt。
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { maxIsoDate, unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, specFor, writeDatasetFile } from './lib/dataset-specs.mjs'

const args = process.argv.slice(2)
const root = args.includes('--root') ? resolve(args[args.indexOf('--root') + 1]) : fileURLToPath(new URL('..', import.meta.url))
const check = args.includes('--check')
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--root')
const dir = join(root, 'public/data')
const STATIC_KEYS = ['schemaVersion', 'frequency', 'calendar', 'expectedLagDays', 'currency']
const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'))

/** 需要跨文件信息的数据日：搜索索引取公司库行情日，综合策略取宏观攻守读数日 */
function overridesFor(name) {
  if (name === 'company-index.json') {
    const companyDates = Object.fromEntries(['cn', 'hk', 'us', 'adr'].map(m => { try { return [m, unwrapDataset(read(`${m}.json`)).meta?.asOf ?? null] } catch { return [m, null] } }))
    const asOfByMarket = { cn: companyDates.cn, hk: companyDates.hk, us: maxIsoDate([companyDates.us, companyDates.adr]) }
    return { asOf: maxIsoDate(Object.values(asOfByMarket)), asOfByMarket }
  }
  if (name === 'combined-strategy.json') {
    try { return { asOf: read('macro-posture.json').current?.asOf ?? null } } catch { return { asOf: null } }
  }
  return {}
}

/** public/data 下全部 .json 的相对路径（含子目录） */
function listJson(sub = '') {
  return readdirSync(join(dir, sub), { withFileTypes: true }).flatMap(entry => {
    const rel = sub ? `${sub}/${entry.name}` : entry.name
    if (entry.isDirectory()) return listJson(rel)
    return entry.name.endsWith('.json') ? [rel] : []
  })
}
/** 命令行给的文件 → public/data 下的相对路径（接受绝对路径、相对仓库根或相对当前目录的路径） */
const toRel = arg => {
  const abs = resolve(arg)
  const rel = relative(dir, abs)
  if (!rel.startsWith('..')) return rel.replace(/\\/g, '/')
  return arg.replace(/^\.?\/?public\/data\//, '')
}

// 公司库先于搜索索引处理（索引的数据日取自它们）；etf-uptrend 子目录靠后处理
const order = name => (name === 'company-index.json' ? 1 : name.startsWith('etf-uptrend/') ? 2 : 0)
const names = (only.length ? only.map(toRel) : listJson()).filter(f => {
  if (specFor(f)) return true
  if (only.length) throw new Error(`${f} 没有外壳规则（scripts/lib/dataset-specs.mjs）`)
  return false
}).sort((a, b) => order(a) - order(b) || a.localeCompare(b))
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
  const expected = envelopeFor(name, data, overrides)
  const seen = new Set()
  const source = [...expected.source, ...(meta?.source ?? [])].filter(entry => {
    if (seen.has(entry.id)) return false
    seen.add(entry.id)
    return true
  })
  const written = writeDatasetFile(file, data, { ...overrides, source })
  console.log(`${written ? '已写' : '未变'} ${name}`)
}
if (check) {
  for (const p of problems) console.error(p)
  console.log(problems.length ? `${problems.length} 个文件需要处理` : `${names.length} 个已注册文件的外壳都与规则一致`)
  if (problems.length) process.exitCode = 1
}
