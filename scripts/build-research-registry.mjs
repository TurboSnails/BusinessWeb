// 「研究中 · 查研究」的数据：public/data/research-registry.json（列表）与 research-registry-text.json（全文，展开时才取）。
// 两份都不进 git，predev / prebuild 时生成；research-py/labkit 读同一份，用 ledgerSha256 与 studiesSha256 判断是否过期。
// 只有登记簿缺失或解析到 0 行才失败：别人少打一个竖线不该让两个站都发不出去。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { writeDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset } from './lib/dataset-specs.mjs'
import { buildRegistry, VERDICTS } from './lib/research-registry.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export function generate(root = ROOT, log = console) {
  const read = path => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null)
  const ledger = read('docs/research/LEDGER.md')
  if (ledger == null) throw new Error('缺少 docs/research/LEDGER.md')
  const studies = read('docs/research/short-term-studies.csv')
  if (studies == null) log.warn('[research-registry] 缺少 short-term-studies.csv，短线研究只按登记簿文字归类')

  const out = buildRegistry(ledger, studies ?? '', { fileExists: path => existsSync(join(root, path)) })
  if (!out.rows.length) throw new Error('docs/research/LEDGER.md 里没有解析到任何登记行（以「| L-」开头的行）')
  for (const warning of out.warnings) log.warn(`[research-registry] ${warning}`)

  const asOf = out.rows.map(r => r.date).filter(Boolean).sort().at(-1) ?? null
  const sha256 = text => createHash('sha256').update(text).digest('hex')
  // 两份文件分别写入。读取时同时核对来源与归类规则版本，防止跨次构建拼接。
  const revision = { registryVersion: 3, ledgerSha256: sha256(ledger), studiesSha256: studies == null ? null : sha256(studies) }
  // 只投影规则与判定，策略总览不下载选股器的逐股明细。
  const screen = read('public/data/fundamental-quant/screen-cn.json')
  const presets = screen ? JSON.parse(screen).presets.map(({ key, label, verdict, verdictNote }) =>
    ({ key, label, verdict, verdictNote })) : []
  const files = [
    ['research-registry.json', { rows: out.rows, presets }],
    ['research-registry-text.json', out.texts],
  ]
  log.log(`[research-registry] 行数 ${out.rows.length}，警告 ${out.warnings.length}`)
  log.log(`[research-registry] ${VERDICTS.map(v => `${v} ${out.rows.filter(r => r.verdict === v).length}`).join('，')}`)
  for (const [name, payload] of files) {
    const path = join(root, 'public/data', name)
    // 全文那份是 wrapped 外壳，载荷键会进 data，哈希要在包好之后加到外层
    const envelope = { ...envelopeFor(name, payload, { asOf }), ...revision }
    const written = writeDataset(path, envelope, { serialize: env => serializeDataset(name, env) })
    log.log(`[research-registry] ${written ? '已写入' : '未变化'} ${name}（gzip ${gzipSync(readFileSync(path)).length} 字节）`)
  }
  return out
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) generate()
