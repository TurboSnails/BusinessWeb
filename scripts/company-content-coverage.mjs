#!/usr/bin/env node
// 公司研究资料缺口检查（只读）：默认用 buildResolvedCompanies 合并五市场后再查，
// 与详情页/分片同一口径。不读 site-text，不改数据。
// 用法：node scripts/company-content-coverage.mjs [--json] [--root DIR] [--samples N]
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { datasetPayload } from './lib/dataset-envelope.mjs'

export const MARKETS = ['us', 'ndx', 'adr', 'hk', 'cn']

/** 研究内容字段；不含估值情景、行情锚点、赔率。 */
export const RESEARCH_FIELDS = [
  { id: 'thesis', label: '核心逻辑' },
  { id: 'risk', label: '风险' },
  { id: 'next', label: '跟踪项' },
  { id: 'sources', label: '资料来源' },
  { id: 'profile', label: '公司简介' },
  { id: 'moat', label: '护城河' },
]

const PLACEHOLDER_RE = /程序化初筛占位|尚未形成投资论点|待补充|待撰写|待填充|占位文案|^占位$|FIXME|TODO\b|TBD\b/i
const MISSING_TOKEN_RE = /\[MISSING\]/g
const SOURCE_HINT_RE = /原件|来源|公告|核读|披露|年报|季报|财报|10-[KQ]\b|PDF|https?:\/\//i
const PURE_DATE_ASOF_RE = /^\d{4}-\d{2}-\d{2}(?:[ T]\S*)?$/

const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v)

export function companyPage(market, code) {
  return `/research-notes/${market}/${encodeURIComponent(code)}`
}

const SECTIONS = {
  thesis: 'cd-thesis', moat: 'cd-thesis', risk: 'cd-risk', next: 'cd-next',
  profile: 'cd-profile', sources: 'cd-asof', researchReport: 'cd-research-report',
}

export function locator(market, code, field) {
  const page = companyPage(market, code)
  return SECTIONS[field] ? `${page}#${SECTIONS[field]}` : page
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

export function loadIndexItems(doc) {
  if (isRecord(doc) && Array.isArray(doc.items)) return doc.items
  const payload = datasetPayload(doc)
  if (Array.isArray(payload)) return payload
  if (isRecord(payload) && Array.isArray(payload.items)) return payload.items
  throw new Error('company-index 须含 items 数组')
}

/** company-refs 是 inline 外壳，映射在 items。 */
export function loadRefsItems(doc) {
  if (isRecord(doc?.items)) return doc.items
  const payload = datasetPayload(doc)
  if (isRecord(payload?.items)) return payload.items
  throw new Error('company-refs 须含 items 映射')
}

export function flattenText(value) {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(flattenText).filter(Boolean).join('\n')
  if (isRecord(value)) return Object.values(value).map(flattenText).filter(Boolean).join('\n')
  return String(value)
}

export function isEmptyValue(value) {
  if (value == null) return true
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return value.length === 0 || value.every(isEmptyValue)
  if (isRecord(value)) return Object.keys(value).length === 0
  return false
}

export function substantiveText(value) {
  const raw = flattenText(value)
  if (!raw.trim()) return ''
  return raw
    .replace(MISSING_TOKEN_RE, ' ')
    .replace(PLACEHOLDER_RE, ' ')
    .replace(/未赋概率|本次未取到|分部占比本次未取到|未取到/g, ' ')
    .replace(/[\s[\]{}()（）"',，。、:：;；/\\|-]+/g, ' ')
    .trim()
}

export function isPlaceholderValue(value) {
  const raw = flattenText(value)
  if (!raw.trim()) return false
  if (PLACEHOLDER_RE.test(raw)) return true
  return raw.includes('[MISSING]') && !substantiveText(value)
}

/** 纯日期 / 日期时间 asOf 不算资料来源证据。 */
export function isPureDateAsOf(asOf) {
  if (typeof asOf !== 'string') return false
  return PURE_DATE_ASOF_RE.test(asOf.trim())
}

export function asOfHasEvidence(asOf) {
  if (typeof asOf !== 'string' || !asOf.trim()) return false
  if (isPureDateAsOf(asOf)) return false
  return SOURCE_HINT_RE.test(asOf.split('原研究：').at(-1))
}

/** 资料来源：researchReport、带证据的 asOf、原件类 metrics；不算行情 refresh、不算纯日期 asOf。 */
export function extractSources(company) {
  const parts = []
  if (typeof company.url === 'string' && /^https?:\/\//.test(company.url)) parts.push(company.url)
  if (typeof company.researchReport === 'string' && company.researchReport.trim()) {
    parts.push(`researchReport:${company.researchReport}`)
  }
  if (asOfHasEvidence(company.asOf)) parts.push(company.asOf)
  for (const row of company.metrics || []) {
    if (!Array.isArray(row) || row.length < 2) continue
    if (/行情|价格锚点|现价|股价/.test(row[0])) continue
    const line = `${row[0] ?? ''}：${row[1] ?? ''}`
    if (SOURCE_HINT_RE.test(line)) parts.push(line)
  }
  return parts
}

export function hasSources(company) {
  return extractSources(company).length > 0
}

function issue(partial) {
  return {
    market: partial.market,
    code: partial.code ?? null,
    name: partial.name ?? null,
    kind: partial.kind,
    field: partial.field ?? null,
    label: partial.label ?? null,
    path: partial.path,
    detail: partial.detail,
    sample: partial.sample ?? null,
  }
}

function isAutoScreen(company) {
  return !!(company.auto && !company.reviewed && !company.researchReport)
}

export function fieldStatus(company, fieldId) {
  if (fieldId === 'sources') {
    if (isAutoScreen(company)) {
      return { status: 'na', reason: '程序化初筛页不要求独立研究报告' }
    }
    if (!hasSources(company)) {
      return { status: 'missing', reason: '缺少 researchReport / 带证据的 asOf / 原件类指标（纯日期 asOf 不算）' }
    }
    if (extractSources(company).every(isPlaceholderValue)) {
      return { status: 'placeholder', reason: '来源字段为占位', sample: extractSources(company)[0]?.slice(0, 120) }
    }
    return { status: 'ok' }
  }

  if (isAutoScreen(company) && (fieldId === 'moat' || fieldId === 'profile')) {
    return { status: 'na', reason: '程序化初筛页不要求护城河/简介深度' }
  }

  const value = company[fieldId]
  if (value === undefined || isEmptyValue(value)) {
    return { status: 'missing', reason: '字段缺失或为空' }
  }
  if (isPlaceholderValue(value)) {
    return {
      status: 'placeholder',
      reason: '占位或仅含 [MISSING]',
      sample: flattenText(value).slice(0, 120),
    }
  }
  return { status: 'ok' }
}

export function inspectCompany(company, { market = company.market } = {}) {
  const issues = []
  const { code, name } = company

  if (company.market && company.market !== market) {
    issues.push(issue({
      market, code, name, kind: 'inconsistent', field: 'market', label: '市场字段',
      path: locator(market, code, 'market'),
      detail: `检查市场为 ${market}，记录 market=${company.market}`,
      sample: String(company.market),
    }))
  }

  for (const field of RESEARCH_FIELDS) {
    const result = fieldStatus(company, field.id)
    if (result.status === 'ok') continue
    issues.push(issue({
      market, code, name,
      kind: result.status,
      field: field.id,
      label: field.label,
      path: locator(market, code, field.id),
      detail: result.reason,
      sample: result.sample ?? (result.status === 'missing' ? null : flattenText(company[field.id]).slice(0, 120)),
    }))
  }
  return issues
}

export function inspectCrossFiles(company, { market, indexEntry, refEntry, root }) {
  const issues = []
  const { code, name } = company
  const page = locator(market, code)

  if (!indexEntry) {
    issues.push(issue({
      market, code, name, kind: 'missing', field: 'index', label: '公司索引',
      path: page,
      detail: '合并后公司不在 company-index.items',
    }))
  } else if (indexEntry.n && name && indexEntry.n !== name) {
    issues.push(issue({
      market, code, name, kind: 'inconsistent', field: 'name', label: '名称',
      path: page,
      detail: `索引名称「${indexEntry.n}」与合并后「${name}」不一致`,
      sample: `${indexEntry.n} ≠ ${name}`,
    }))
  }

  if (!refEntry) {
    issues.push(issue({
      market, code, name, kind: 'missing', field: 'refs', label: '公司关联',
      path: `public/data/company-refs.json#items.${market}:${code}`,
      detail: '合并后公司不在 company-refs.items',
    }))
  } else if (refEntry.n && name && refEntry.n !== name) {
    issues.push(issue({
      market, code, name, kind: 'inconsistent', field: 'name', label: '名称',
      path: `public/data/company-refs.json#items.${market}:${code}`,
      detail: `refs 名称「${refEntry.n}」与合并后「${name}」不一致`,
      sample: `${refEntry.n} ≠ ${name}`,
    }))
  }

  const rel = company.researchReport
  if (typeof rel === 'string' && rel.trim()) {
    const [cleaned, fragment] = rel.trim().replace(/^\//, '').split('#')
    const file = cleaned && [join(root, 'public', cleaned), join(root, cleaned)].find(existsSync)
    const missingAnchor = file && fragment && /\.html?$/i.test(cleaned) &&
      !Array.from(readFileSync(file, 'utf8').matchAll(/\sid\s*=\s*["']([^"']+)["']/gi), m => m[1]).includes(fragment)
    if (!file || missingAnchor) {
      issues.push(issue({
        market, code, name, kind: 'inconsistent', field: 'researchReport', label: '研究报告路径',
        path: locator(market, code, 'researchReport'),
        detail: missingAnchor ? `researchReport 缺少公司锚点：${rel}` : `researchReport 文件不存在：${rel}`,
        sample: rel,
      }))
    }
  }

  return issues
}

function bump(map, key, n = 1) {
  map[key] = (map[key] || 0) + n
}

function summarize(issues, base) {
  const summary = {
    companyCount: base.companyCount || 0,
    indexCount: base.indexCount || 0,
    issueCount: 0,
    byKind: {},
    byField: {},
  }
  for (const it of issues) {
    bump(summary.byKind, it.kind)
    if (it.kind === 'na') continue
    summary.issueCount++
    if (it.field) bump(summary.byField, it.field)
  }
  return summary
}

export function pickSamples(issues, sampleLimit = 8) {
  const buckets = new Map()
  for (const it of issues) {
    const key = `${it.kind}:${it.field || '_'}`
    const list = buckets.get(key) || []
    if (list.length < sampleLimit) list.push(it)
    buckets.set(key, list)
  }
  return [...buckets.entries()].map(([key, samples]) => ({ key, samples }))
}

export function rankCategories(issues) {
  const scores = new Map()
  for (const it of issues) {
    if (it.kind === 'na') continue
    const key = `${it.kind}:${it.field || it.label || 'other'}`
    const cur = scores.get(key) || { key, kind: it.kind, field: it.field, label: it.label, count: 0, sample: null }
    cur.count += 1
    if (!cur.sample) cur.sample = it
    scores.set(key, cur)
  }
  return [...scores.values()].sort((a, b) => b.count - a.count)
}

/**
 * @param {object} input
 * @param {Record<string, object[]>} input.companiesByMarket 已合并公司（默认来自 buildResolvedCompanies）
 * @param {object[]} input.indexItems
 * @param {Record<string, {n?: string}>} input.refs company-refs.items
 */
export function runCoverageCheck({
  companiesByMarket = {},
  indexItems = [],
  refs = {},
  root = process.cwd(),
  sampleLimit = 8,
} = {}) {
  const issues = []
  const byMarket = {}

  for (const market of MARKETS) {
    const companies = companiesByMarket[market] || []
    const indexForMarket = indexItems.filter(i => i.m === market)
    const byCode = new Map(companies.map(c => [c.code, c]))
    const marketIssues = []

    for (const company of companies) {
      const key = `${market}:${company.code}`
      marketIssues.push(...inspectCompany(company, { market }))
      marketIssues.push(...inspectCrossFiles(company, {
        market,
        indexEntry: indexForMarket.find(i => i.c === company.code),
        refEntry: refs[key],
        root,
      }))
    }

    for (const entry of indexForMarket) {
      if (byCode.has(entry.c)) continue
      marketIssues.push(issue({
        market,
        code: entry.c,
        name: entry.n,
        kind: 'no_detail',
        field: 'resolved',
        label: '合并详情',
        path: locator(market, entry.c),
        detail: '索引有记录，但 buildResolvedCompanies 合并结果中无此公司',
      }))
    }

    issues.push(...marketIssues)
    byMarket[market] = {
      summary: summarize(marketIssues, {
        companyCount: companies.length,
        indexCount: indexForMarket.length,
      }),
      samples: pickSamples(marketIssues, sampleLimit),
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    markets: MARKETS,
    researchFields: RESEARCH_FIELDS.map(f => ({ id: f.id, label: f.label })),
    summary: summarize(issues, {
      companyCount: MARKETS.reduce((n, m) => n + (companiesByMarket[m]?.length || 0), 0),
      indexCount: indexItems.filter(i => MARKETS.includes(i.m)).length,
    }),
    byMarket,
    topCategories: rankCategories(issues),
    issues,
  }
}

/**
 * esbuild 打包 buildResolvedCompanies，与 build-company-index.mjs 同套路。
 * @returns {Promise<Record<string, object[]>>}
 */
export async function loadResolvedCompanies(root) {
  const { build } = await import('esbuild')
  const entry = `
    import { buildResolvedCompanies } from './companyShardBuild'
    export async function collect(markets, readJson) {
      const out = {}
      for (const m of markets) {
        const map = await buildResolvedCompanies(m, readJson)
        out[m] = [...map.values()]
      }
      return out
    }
  `
  const res = await build({
    stdin: { contents: entry, resolveDir: join(root, 'src/data'), loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'silent',
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = await mkdtemp(join(tmpdir(), 'company-content-coverage-'))
  const file = join(dir, 'bundle.mjs')
  try {
    await writeFile(file, res.outputFiles[0].text)
    const { collect } = await import(pathToFileURL(file).href)
    return await collect(MARKETS, async relativePath =>
      JSON.parse(await readFile(join(root, 'public/data', relativePath), 'utf8')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function loadFromRoot(root, { sampleLimit = 8 } = {}) {
  const data = join(root, 'public', 'data')
  const companiesByMarket = await loadResolvedCompanies(root)
  const indexItems = loadIndexItems(readJson(join(data, 'company-index.json')))
  const refs = loadRefsItems(readJson(join(data, 'company-refs.json')))
  return runCoverageCheck({ companiesByMarket, indexItems, refs, root, sampleLimit })
}

export function renderMarkdown(report) {
  const lines = [
    '# 公司研究资料缺口',
    '',
    `生成时间：${report.generatedAt}`,
    '',
    '## 总览',
    '',
    `- 合并后公司数：${report.summary.companyCount}`,
    `- 索引（五市场）：${report.summary.indexCount}`,
    `- 待核查条数（不含不适用项）：${report.summary.issueCount}`,
    `- 按 kind：${JSON.stringify(report.summary.byKind)}`,
    `- 按 field：${JSON.stringify(report.summary.byField)}`,
    '',
    '## 最值得修（不含 na）',
    '',
  ]
  for (const row of report.topCategories.slice(0, 12)) {
    const s = row.sample
    lines.push(`- **${row.key}** ×${row.count}` + (s ? ` — 例 ${s.market}:${s.code} @ ${s.path}` : ''))
  }
  lines.push('', '## 分市场', '')
  for (const market of report.markets) {
    const block = report.byMarket[market]
    lines.push(`### ${market}`, '')
    lines.push(`合并 ${block.summary.companyCount} / 索引 ${block.summary.indexCount} / 问题 ${block.summary.issueCount}`, '')
    lines.push(`kinds：\`${JSON.stringify(block.summary.byKind)}\``, '')
    for (const bucket of block.samples) {
      if (bucket.key.startsWith('na:')) continue
      lines.push(`- \`${bucket.key}\` 样本：`)
      for (const s of bucket.samples) {
        lines.push(`  - ${s.code ?? '—'} ${s.path} — ${s.detail}${s.sample ? `｜${s.sample}` : ''}`)
      }
    }
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

function parseArgs(argv) {
  const out = { json: false, root: null, samples: 8 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') out.json = true
    else if (a === '--root') out.root = argv[++i]
    else if (a === '--samples') out.samples = Number(argv[++i])
    else if (a === '--help' || a === '-h') out.help = true
  }
  return out
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  if (args.help) {
    console.log('Usage: node scripts/company-content-coverage.mjs [--json] [--root DIR] [--samples N]')
    return 0
  }
  const root = resolve(args.root || join(dirname(fileURLToPath(import.meta.url)), '..'))
  const report = await loadFromRoot(root, { sampleLimit: Number.isFinite(args.samples) ? args.samples : 8 })
  if (args.json) console.log(JSON.stringify(report, null, 2))
  else console.log(renderMarkdown(report))
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code }, err => {
    console.error(err)
    process.exitCode = 1
  })
}
