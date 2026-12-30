// Build the public search catalog and text shards using only registered public content.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import ts from 'typescript'
import { namePinyin } from './build-company-index.mjs'
import { datasetPayload, isCalendarDate } from './lib/dataset-envelope.mjs'
import { indexPanoramaPath, readIndexPanorama } from './lib/index-panorama-catalog.mjs'
import { markdownSections } from './lib/site-index-markdown.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MARKETS = ['us', 'ndx', 'adr', 'hk', 'cn']
const BASE = 'https://business-web-black.vercel.app'
const PAGES_BASE = 'https://turbosnails.github.io'
const INDEX = 'site-index.json'
const SHARD_NAME = /^site-text-[a-z0-9-]+\.json$/
const SUMMARY_LIMIT = 140
const CHUNK_LIMIT = 1200
const SHARD_LIMIT = 1_500_000
const TEXT_WARNING = 5_500_000
const TEXT_LIMIT = 6_000_000
const INDEX_LIMIT = 150_000

const EXCLUDED_PATHS = [
  /^\/(?:knowledge|life\/my-analysis|downloads)(?:\/|$)/i,
  /^\/blog\/(?:write(?:\/|$)|[^/]+\/edit(?:\/|$))/i,
  /^\/research-notes\/company(?:\/|$)/i,
  /^\/grid-trading\/records\/.+/i,
  /^\/(?:invest\/(?:top-masters|ai-tools)|lab\/etf-timing-portfolio|etf-review)\/?$/i,
  /\.zip(?:\/|$)/i,
]

const read = path => readFileSync(join(ROOT, path), 'utf8')
const json = path => JSON.parse(read(path))
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0
const clean = text => text.replace(/\s+/g, ' ').trim()
const identityName = text => clean(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const shorten = (s, limit) => Array.from(s).slice(0, limit).join('')
const decode = value => {
  try { return decodeURIComponent(value) } catch { return value }
}

function isPublicPath(path) {
  if (typeof path !== 'string' || /[\\\u0000-\u001f]/.test(path)) return false
  if (!/^\/(?!\/)|^https?:\/\//i.test(path)) return false
  const url = new URL(path, BASE)
  const pathname = decode(url.pathname).replace(/^\/BusinessWeb(?=\/|$)/i, '')
  return !EXCLUDED_PATHS.some(pattern => pattern.test(pathname)) &&
    decode(url.hash).toLowerCase() !== '#owner-sync' &&
    !(pathname === '/blog' && url.hash === '#unlock')
}

async function bundle(contents) {
  const result = await build({
    stdin: { contents, resolveDir: join(ROOT, 'scripts/lib'), loader: 'ts' },
    platform: 'node', format: 'esm', bundle: true, write: false, logLevel: 'silent',
    plugins: [{
      name: 'markdown-raw',
      setup(api) {
        api.onResolve({ filter: /\.md\?raw$/ }, ({ path, resolveDir }) => ({
          path: resolve(resolveDir, path.slice(0, -4)), namespace: 'markdown-raw',
        }))
        api.onLoad({ filter: /./, namespace: 'markdown-raw' }, ({ path }) => ({
          contents: readFileSync(path, 'utf8'), loader: 'text',
        }))
      },
    }],
  })
  return import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64'))
}

// The book register is still in FirstBook.tsx because the sitemap also reads it.
// Read only the literal public chapter records, without evaluating React or the editorial list.
function bookChapters() {
  const file = ts.createSourceFile('FirstBook.tsx', read('src/pages/FirstBook.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const arrays = new Map()
  for (const statement of file.statements.filter(ts.isVariableStatement)) {
    for (const item of statement.declarationList.declarations) {
      if (['PARTS', 'EXTRA_FILES'].includes(item.name.getText(file))) arrays.set(item.name.getText(file), item.initializer)
    }
  }
  const results = []
  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const fields = Object.fromEntries(node.properties.filter(ts.isPropertyAssignment)
        .filter(p => ts.isStringLiteral(p.initializer)).map(p => [p.name.getText(file), p.initializer.text]))
      if (['done', 'draft'].includes(fields.status) && fields.file && fields.title) results.push(fields)
    }
    ts.forEachChild(node, visit)
  }
  for (const node of arrays.values()) visit(node)
  return results
}

function marketRecords(source, market) {
  const file = `public/data/${market}.json`
  if (market !== 'ndx' || existsSync(join(ROOT, file))) {
    const records = json(file)
    return source.resolveMarket(market).then(result => ({
      rows: result.merge(datasetPayload(records)),
      asOf: records.asOf,
    }))
  }
  return source.resolveMarket(market).then(result => ({ rows: result.merge([]) }))
}

function referenceUrl(href, from, bookFiles, noteFiles) {
  if (!href || href.startsWith('#')) return null
  const local = decode(href.split(/[?#]/, 1)[0])
  if (from.startsWith('/first-book/read/')) {
    // FirstBook only turns literal known chapter filenames into internal links.
    if (bookFiles.has(local)) return bookFiles.get(local)
    if (!/^https?:\/\//i.test(href)) return null
  }
  if (from.startsWith('/notes/') && noteFiles.has(local)) return noteFiles.get(local)
  try {
    const url = new URL(href, BASE + from)
    if (![BASE, PAGES_BASE].includes(url.origin)) return null
    const path = url.origin === PAGES_BASE ? url.pathname.replace(/^\/BusinessWeb(?=\/|$)/, '') : url.pathname
    return path + url.search + url.hash
  } catch {
    return null
  }
}

function buildCatalog(source) {
  const entries = new Map()
  const groupsByUrl = new Map()
  const clusters = new Map(source.INVEST_GROUPS.map(group => [group.id, group.title]))
  for (const group of source.INVEST_GROUPS) {
    for (const link of group.links) groupsByUrl.set(link.path, { group: group.id, parent: link.tabOf })
  }
  const extraClusters = {
    'etf-notes': 'ETF 笔记',
    'trend-research': '主题研究',
    'company-library': '公司库',
    'ai-lab': 'AI 实验室',
    other: '其他',
  }
  for (const [id, label] of Object.entries(extraClusters)) clusters.set(id, label)
  const clusterFor = url => {
    const pathname = url.split(/[?#]/, 1)[0]
    if (pathname.startsWith('/first-book')) return 'rules'
    if (pathname.startsWith('/notes')) return 'etf-notes'
    if (pathname.startsWith('/future-trends') || pathname === '/industry-landscape') return 'trend-research'
    if (pathname === '/ai' || pathname.startsWith('/ai/')) return 'ai-lab'
    return groupsByUrl.get(url)?.group ?? groupsByUrl.get(pathname)?.group ?? 'other'
  }
  function add({ u, t, k = 'page', c = clusterFor(u), s, parent, a }) {
    if (!isPublicPath(u)) throw new Error(`Excluded index entry: ${u}`)
    const excerpt = s ? shorten(clean(s), SUMMARY_LIMIT) : ''
    const f = source.isStaticToolPath(u) || source.isNotesPath(u) || source.isAbsoluteUrl(u)
    entries.set(u, {
      id: u, u, t: clean(t), k, c,
      ...(excerpt && { s: excerpt }),
      ...namePinyin(t),
      ...(a && { a: 1 }),
      ...(f && { f: 1 }),
      parent,
    })
  }
  for (const page of source.SEARCHABLE_PAGES) {
    if (!isPublicPath(page.path) || entries.has(page.path)) continue
    const link = groupsByUrl.get(page.path)
    add({ u: page.path, t: page.label, s: page.desc, parent: link?.parent, a: page.archived })
  }
  return { add, clusters, entries }
}

function relatedCompanyPaths(row, companiesByListing) {
  const paths = new Set()
  // Overseas in the trend catalog also includes Japan, Europe and private firms.
  // Only an explicit HK suffix or a verified primary listing can identify a market here.
  for (const listing of row.code.split('/').map(code => code.trim())) {
    if (/^\d{4,5}\.HK$/i.test(listing)) {
      const company = companiesByListing.get(`hk:${Number(listing.split('.')[0])}`)
      if (company) paths.add(company.path)
    }
  }
  if (row.key.startsWith('中国:') && /^\d{6}$/.test(row.key.slice(3))) {
    const company = companiesByListing.get(`cn:${row.key.slice(3)}`)
    if (company) paths.add(company.path)
  }
  if (row.key.startsWith('海外:') && row.currency === 'USD') {
    const code = row.key.slice(3).toUpperCase()
    if (/^[A-Z][A-Z0-9.-]*$/.test(code)) {
      for (const market of ['us', 'ndx', 'adr']) {
        const company = companiesByListing.get(`${market}:${code}`)
        if (company && company.name === identityName(row.name)) paths.add(company.path)
      }
    }
  }
  return paths
}

function addTabs(add, parent, items, { parameter = 'tab', kind = 'tab' } = {}) {
  for (const item of items) {
    add({ u: `${parent}?${parameter}=${encodeURIComponent(item.id)}`, t: item.label, s: item.hint, k: kind, parent })
  }
}

function addViews(source, add) {
  for (const tabs of [source.KPL_TABS, source.THS_TABS, source.JIXING_TABS]) {
    for (const tab of tabs.slice(1)) add({ u: tab.id, t: tab.label, k: 'tab', parent: tabs[0].id })
  }
  addTabs(add, '/invest/strategy-lab', Object.entries(source.TAB_LABEL).map(([id, label]) => ({ id, label })))
  addTabs(add, '/future-trends', source.TREND_TABS, { kind: 'trend' })
  addTabs(add, '/industry-landscape', [
    ...Object.entries(source.INDUSTRY_SOURCES).map(([id, row]) => ({ id, label: row.label, hint: row.description })),
    source.CARDS_TAB,
  ], { kind: 'industry' })
  addTabs(add, '/invest/us-data', Object.values(source.USDC_PANELS))
  addTabs(add, '/invest/national-team', source.NATIONAL_TEAM_TABS)
  addTabs(add, '/investment-plan-2026', source.PLAN_TABS)
  addTabs(add, '/monitor', source.MONITOR_TABS)
  addTabs(add, '/invest/macro-masters', source.MASTER_VIEWS, { parameter: 'view' })
  addTabs(add, '/invest/index-valuation', source.INDEX_VALUATION_TABS)
  addTabs(add, '/research-notes', source.RESEARCH_TABS)
  // AI Token 11 个选项与「推理与数据平台」的 2 个子选项；叙事引擎与基本面量化的页签
  const ai = '/invest/ai-token-economics'
  addTabs(add, ai, source.ATE_TAB_META ?? [])
  for (const { id, label } of source.MIDDLE_SEG_META ?? []) {
    add({ u: `${ai}?tab=middle&seg=${encodeURIComponent(id)}`, t: label, k: 'tab', parent: `${ai}?tab=middle` })
  }
  addTabs(add, '/invest/narrative', source.NARRATIVE_TAB_META ?? [])
  addTabs(add, '/invest/fundamental-quant', source.FQ_TAB_META ?? [])
  for (const { id, label } of source.RESEARCH_MARKETS) {
    add({ u: `/research-notes?tab=companies&m=${id}`, t: `${label}公司库`, k: 'tab', parent: '/research-notes?tab=companies' })
  }
  for (const { id, label } of source.COMPANY_VIEWS) {
    add({ u: `/research-notes?tab=companies&v=${id}`, t: label, k: 'tab', parent: '/research-notes?tab=companies' })
  }
  for (const { id, label } of source.NOTE_VIEWS) {
    add({ u: `/research-notes?tab=notes&n=${id}`, t: label, k: 'tab', a: id === 'v6', parent: '/research-notes?tab=notes' })
  }
}

// 指数全景是整页静态工具：每只指数直达页内路由，挂在「指数全景」入口下，f 标识由现有规则整页跳转。
function addIndexPanorama(add) {
  for (const row of readIndexPanorama(ROOT)) {
    add({ u: indexPanoramaPath(row.code), t: `${row.name}（${row.code}）`, k: 'tab', s: [row.description, row.category].filter(Boolean).join(' · '), parent: '/index-panorama/' })
  }
}

function contentCollector() {
  const textByFile = new Map()
  const markdownLinks = []
  let newestDate = ''
  function seeDate(value) {
    const day = typeof value === 'string' ? value.slice(0, 10) : ''
    if (day > newestDate && isCalendarDate(day)) newestDate = day
  }
  function text(kind, entry, fields, { part, title, heading, url } = {}) {
    const joined = [...new Set(fields.flat(Infinity).filter(x => typeof x === 'string').map(clean).filter(Boolean))].join(' ')
    if (!joined) return
    const key = part ? `${kind}-${part}` : kind
    const shard = textByFile.get(key) ?? { kind, chunks: [] }
    textByFile.set(key, shard)
    const record = { e: entry, ...(title && { t: title }), ...(heading && { h: heading }), ...(url && { u: url }) }
    let rest = joined
    while (rest.length > CHUNK_LIMIT) {
      const prefix = rest.slice(0, CHUNK_LIMIT)
      const boundary = Math.max(...['。', '；', ' ', '！', '？'].map(separator => prefix.lastIndexOf(separator)))
      // Prefer sentence/word boundaries near the limit. Don't split a surrogate pair.
      let length = boundary >= CHUNK_LIMIT * 0.7 ? boundary + 1 : CHUNK_LIMIT
      if (/[\uD800-\uDBFF]/.test(rest[length - 1])) length--
      shard.chunks.push({ ...record, x: rest.slice(0, length).trimEnd() })
      rest = rest.slice(length).trimStart()
    }
    if (rest) shard.chunks.push({ ...record, x: rest })
  }
  function markdown(kind, entry, raw, addSection) {
    const { sections, links } = markdownSections(raw, !!addSection)
    for (const section of sections) {
      const url = section.anchor ? `${entry}#${section.anchor}` : undefined
      if (section.startsAnchor && section.title) addSection(url, section.title)
      text(kind, entry, [section.text], { heading: section.title, url })
    }
    for (const href of links) markdownLinks.push([entry, href])
  }
  return { textByFile, markdownLinks, seeDate, text, markdown, get generatedAt() { return newestDate } }
}

function addArticles(source, add, content) {
  const bookFiles = new Map()
  const noteFiles = new Map()
  for (const chapter of bookChapters()) {
    if (basename(chapter.file) !== chapter.file || !chapter.file.endsWith('.md')) throw new Error('Invalid public chapter filename')
    const u = `/first-book/read/${encodeURIComponent(chapter.file)}`
    bookFiles.set(chapter.file, u)
    add({ u, t: chapter.title, k: 'chapter', parent: '/first-book/slow-is-fast' })
    content.markdown('chapter', u, read(`public/first-book/${chapter.file}`),
      (url, t) => add({ u: url, t, k: 'section', parent: u }))
  }
  for (const note of source.NOTES) {
    if (!/^[\w-]+$/.test(note.slug)) throw new Error(`Invalid note slug: ${note.slug}`)
    const u = `/notes/${note.slug}`
    noteFiles.set(`${note.slug}.md`, u)
    add({ u, t: note.title, k: 'note', s: note.summary, parent: '/notes' })
    content.seeDate(note.date)
    content.markdown('note', u, read(`public/notes/${note.slug}.md`))
  }
  for (const item of source.MASTERS) {
    const u = `/invest/macro-masters/${item.slug}`
    add({ u, t: item.name, k: 'master', s: item.oneLiner, parent: '/invest/macro-masters' })
    content.markdown('master', u, read(`docs/research/macro-masters/${item.slug}/README.md`))
  }
  for (const item of source.BLOGGER_VIEWS) {
    const u = `/invest/blogger-views/${item.slug}`
    add({ u, t: item.name, s: item.summary, parent: '/invest/blogger-views' })
    content.seeDate(item.updated)
    content.markdown('misc', u, item.markdown)
  }
  for (const post of json('src/content/blog/manifest.json')) {
    if (post.status !== 'published' || post.visibility === 'private' || post.source === 'cloud') continue
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) || post.file !== `src/content/blog/posts/${post.slug}.md`) {
      throw new Error('Invalid published blog source')
    }
    const u = `/blog/${post.slug}`
    add({ u, t: post.title, s: post.summary, parent: '/blog' })
    content.seeDate(post.updatedAt)
    content.seeDate(post.publishedAt)
    content.markdown('misc', u, read(post.file))
  }
  return { bookFiles, noteFiles }
}

function addResearch(source, add, content) {
  for (const row of source.LAB_STUDIES) {
    const parent = `/invest/strategy-lab?tab=${row.tab}`
    const u = `${parent}#${row.id}`
    add({ u, t: row.title, k: 'study', s: row.summary, parent })
    content.seeDate(row.date)
    content.text('misc', u, [row.summary])
  }
  for (const row of source.VERIFIED) {
    const u = `/invest/verified?tab=${row.id}`
    add({ u, t: row.label, k: 'strategy', s: row.explain, parent: '/invest/verified' })
    content.text('misc', u, [row.explain, row.pros, row.reasons, row.advice, row.shadow])
  }
  for (const row of source.LAB_DIRECTIONS) {
    const u = `/ai/${row.slug}`
    add({ u, t: row.title, k: 'ai', s: row.reason, parent: '/ai' })
    content.text('misc', u, [row.reason, row.why, row.firstStep])
    for (const log of row.logs) content.seeDate(log.date)
  }
  for (const trend of source.TRENDS) {
    content.text('misc', `/future-trends?tab=${trend.id}`, [trend.oneLine, trend.stage, trend.why, trend.verify, trend.risks, trend.book])
  }
  for (const [id, item] of Object.entries(source.INDUSTRY_SOURCES)) {
    content.text('misc', `/industry-landscape?tab=${id}`, [item.description])
  }
  content.seeDate(source.FUTURE_TRENDS_ASOF)
  for (const row of source.RESEARCH_INDEX) {
    const u = `/future-trends/company/${encodeURIComponent(row.id)}`
    const details = json(`public/research/future-trends-2026-10-09/companies/${encodeURIComponent(row.id)}.json`)
    add({ u, t: row.name, s: row.headline, k: 'trend-company', parent: '/future-trends?tab=core' })
    content.seeDate(row.asOf)
    content.seeDate(row.priceDate)
    content.seeDate(row.priceCheckedAt)
    content.seeDate(details.asOf)
    content.text('trend-company', u, [details.headline, details.moat, details.concern])
    content.text('trend-company', u, [details.profile], { heading: '业务', url: u + '#section-1' })
    content.text('trend-company', u, [details.drivers], { heading: '决定结果的变量', url: u + '#section-2' })
    content.text('trend-company', u, [details.falsification], { heading: '风险与证伪', url: u + '#section-10' })
  }
  content.seeDate(source.MCP.priceAsOf)
  for (const row of source.MCP.companies) {
    const report = source.solidCompanyReport(row)
    const u = `/future-trends/solid-state/${encodeURIComponent(row.id)}`
    add({ u, t: report.name, s: report.conclusion, k: 'solid-company', parent: '/future-trends?tab=solid-state' })
    content.seeDate(report.asOf)
    content.text('solid-company', u, [report.conclusion, report.role, report.evidence])
    for (const [i, section] of report.sections.entries()) {
      content.text('solid-company', u, section.items, { heading: section.title, url: u + `#company-section-${i}` })
    }
  }
}

async function addCompanyText(source, content) {
  const results = await Promise.all(MARKETS.map(market => marketRecords(source, market)))
  const paths = new Set()
  const byListing = new Map()
  for (const [i, { rows, asOf }] of results.entries()) {
    content.seeDate(asOf)
    for (const row of rows) {
      const u = source.companyPath({ m: row.market, c: row.code })
      paths.add(u)
      const code = row.market === 'hk' ? String(Number(row.code)) : row.code.toUpperCase()
      byListing.set(`${row.market}:${code}`, { path: u, name: identityName(row.name) })
      content.seeDate(row.asOf)
      content.seeDate(row.marketRefresh?.priceDate)
      content.text('company', u, [row.headline, row.thesis, row.moat, row.risk], { part: MARKETS[i], title: row.name })
    }
  }
  return { paths, byListing }
}

function orderEntries(catalog) {
  const rows = [...catalog.entries.values()].sort((a, b) => cmp(a.id, b.id))
  const ids = new Map(rows.map((entry, i) => [entry.id, i]))
  const entries = rows.map(({ parent, ...entry }) => {
    if (parent && parent !== entry.id && ids.has(parent)) entry.up = ids.get(parent)
    return entry
  })
  return { ids, entries }
}

function graphEdges(source, ids, content, files, companies) {
  const edges = new Map()
  function link(a, b) {
    const i = ids.get(a), j = ids.get(b)
    if (i === undefined || j === undefined || i === j) return
    const edge = i < j ? [i, j] : [j, i]
    edges.set(edge.join(':'), edge)
  }
  for (const [from, href] of content.markdownLinks) {
    const to = referenceUrl(href, from, files.bookFiles, files.noteFiles)
    if (to && isPublicPath(to)) link(from, ids.has(to) ? to : to.split('#', 1)[0])
  }
  for (const group of source.INDUSTRY_GROUPS) {
    for (const etf of group.items) {
      const slug = source.internalNoteSlug(etf.referenceUrl)
      if (slug) link('/industry-etf', `/notes/${slug}`)
    }
  }
  const companyEdges = []
  for (const row of source.RESEARCH_INDEX) {
    const id = ids.get(`/future-trends/company/${encodeURIComponent(row.id)}`)
    for (const path of relatedCompanyPaths(row, companies.byListing)) companyEdges.push([id, path])
  }
  return {
    edges: [...edges.values()].sort(([a, b], [c, d]) => a - c || b - d),
    companyEdges: companyEdges.sort(([a, b], [c, d]) => a - c || cmp(b, d)),
  }
}

function makeShards(textByFile) {
  const files = new Map()
  for (const [key, { kind, chunks }] of [...textByFile].sort(([a], [b]) => cmp(a, b))) {
    const emptySize = Buffer.byteLength(JSON.stringify({ kind, chunks: [] }) + '\n')
    const parts = [[]]
    let partSize = emptySize
    for (const chunk of chunks) {
      const length = Buffer.byteLength(JSON.stringify(chunk)) + 1
      if (partSize + length > SHARD_LIMIT) {
        parts.push([])
        partSize = emptySize
      }
      parts.at(-1).push(chunk)
      partSize += length
    }
    for (const [i, part] of parts.entries()) {
      const suffix = parts.length > 1 ? `-${i + 1}` : ''
      files.set(`site-text-${key}${suffix}.json`, { kind, chunks: part })
    }
  }
  return files
}

function validate(index, shards, companyPaths, complete) {
  const entries = new Map(index.entries.map(entry => [entry.id, entry]))
  const clusters = new Set(index.clusters.map(c => c.id))
  const counts = {}
  for (const entry of index.entries) {
    if (!isPublicPath(entry.u) || !clusters.has(entry.c) || !entry.t ||
      (entry.up !== undefined && !index.entries[entry.up])) throw new Error(`Invalid entry: ${entry.id}`)
    counts[entry.k] = (counts[entry.k] ?? 0) + 1
  }
  for (const [a, b] of index.edges) {
    if (!index.entries[a] || !index.entries[b] || a >= b) throw new Error(`Invalid graph edge: ${a}, ${b}`)
  }
  for (const [a, path] of index.companyEdges ?? []) {
    if (!index.entries[a] || !companyPaths.has(path) || !isPublicPath(path)) throw new Error(`Invalid company edge: ${a}, ${path}`)
  }
  const indexedCompanies = new Set()
  let textBytes = 0
  for (const { kind, file, chunks } of index.text) {
    const shard = shards.get(file)
    if (!SHARD_NAME.test(file) || kind !== shard?.kind || chunks !== shard.chunks.length) throw new Error(`Invalid shard: ${file}`)
    for (const chunk of shard.chunks) {
      const entry = entries.get(chunk.e)
      const company = kind === 'company' && companyPaths.has(chunk.e)
      if ((!entry && !company) || !isPublicPath(chunk.e) || !chunk.x || chunk.x.length > CHUNK_LIMIT) {
        throw new Error(`Invalid text entry: ${chunk.e}`)
      }
      if (company) {
        if (!chunk.t) throw new Error(`Missing company title: ${chunk.e}`)
        indexedCompanies.add(chunk.e)
      }
      if (chunk.u && (!isPublicPath(chunk.u) || !chunk.u.startsWith(entry?.u + '#') ||
        (kind === 'chapter' && !entries.has(chunk.u)))) throw new Error(`Invalid text anchor: ${chunk.u}`)
      textBytes += Buffer.byteLength(chunk.x)
    }
  }
  if (complete) {
    const minimum = { page: 65, tab: 75, chapter: 55, section: 200, note: 80, master: 9, study: 70, strategy: 9, trend: 12, industry: 18, 'trend-company': 640, 'solid-company': 68, ai: 14 }
    for (const [kind, count] of Object.entries(minimum)) {
      if ((counts[kind] ?? 0) < count) throw new Error(`Coverage for ${kind}: ${counts[kind] ?? 0} < ${count}`)
    }
    if (indexedCompanies.size < 1500 || !index.companyEdges?.length || !index.edges.length) {
      throw new Error(`Company text or graph coverage too low: ${indexedCompanies.size} company texts, ${index.companyEdges?.length ?? 0} company edges, ${index.edges.length} internal edges`)
    }
    if (textBytes > TEXT_LIMIT) throw new Error(`Full text budget: ${textBytes} B > ${TEXT_LIMIT} B`)
    if (textBytes >= TEXT_WARNING) console.warn(`[site-index] Full text nearing budget: ${textBytes} B / ${TEXT_LIMIT} B`)
  }
  return { counts, textBytes }
}

const serialize = value => Buffer.from(JSON.stringify(value) + '\n')

function artifacts(index, shards, companies, complete, buildTextFilter) {
  const stats = validate(index, shards, companies, complete)
  const files = new Map([...shards].map(([file, shard]) => [file, serialize(shard)]))
  if (complete) {
    // 文件名跟随内容变化，旧清单不会拿新版筛选表来排除正文。
    const filters = serialize(Object.fromEntries([...shards].map(([file, shard]) => [
      file, Buffer.from(buildTextFilter(shard)).toString('base64'),
    ])))
    const id = createHash('sha256').update(filters).digest('hex').slice(0, 16)
    index.textFilter = `site-text-pairs-${id}.json`
    files.set(index.textFilter, filters)
  }
  const manifest = serialize(index)
  const manifestGzip = gzipSync(manifest).length
  if (manifestGzip > INDEX_LIMIT) throw new Error(`Index gzip budget: ${manifestGzip} B > ${INDEX_LIMIT} B`)
  for (const [file, data] of files) {
    if (data.length > SHARD_LIMIT) throw new Error(`Shard budget for ${file}: ${data.length} B > ${SHARD_LIMIT} B`)
  }
  files.set(INDEX, manifest)
  return { files, ...stats }
}

async function generate() {
  const source = await bundle("export * from './site-index-sources'")
  const catalog = buildCatalog(source)
  const content = contentCollector()
  addViews(source, catalog.add)
  addIndexPanorama(catalog.add)
  const articleFiles = addArticles(source, catalog.add, content)
  addResearch(source, catalog.add, content)
  const companies = await addCompanyText(source, content)
  const { ids, entries } = orderEntries(catalog)
  const { edges, companyEdges } = graphEdges(source, ids, content, articleFiles, companies)
  const shards = makeShards(content.textByFile)
  const index = {
    version: 1, generatedAt: content.generatedAt,
    clusters: [...catalog.clusters].map(([id, label]) => ({ id, label })),
    entries, edges, companyEdges,
    text: [...shards].map(([file, shard]) => ({ kind: shard.kind, file, chunks: shard.chunks.length })),
  }
  return artifacts(index, shards, companies.paths, true, source.buildTextFilter)
}

async function minimal() {
  const source = await bundle(`
    export { SEARCHABLE_PAGES, INVEST_GROUPS } from '../../src/data/siteMap'
    export { isAbsoluteUrl, isNotesPath, isStaticToolPath } from '../../src/data/notesLinks'
  `)
  const catalog = buildCatalog(source)
  return artifacts({
    version: 1, generatedAt: '', clusters: [...catalog.clusters].map(([id, label]) => ({ id, label })),
    entries: orderEntries(catalog).entries, edges: [], text: [],
  }, new Map(), new Set(), false)
}

function publish(output, files) {
  mkdirSync(output, { recursive: true })
  for (const name of readdirSync(output)) {
    if (name.startsWith('site-text-') && name.endsWith('.json')) rmSync(join(output, name), { force: true })
  }
  for (const [name, data] of files) {
    const target = join(output, name)
    const temporary = join(dirname(target), `.${name}.${process.pid}.tmp`)
    try {
      writeFileSync(temporary, data)
      renameSync(temporary, target)
    } finally {
      rmSync(temporary, { force: true })
    }
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 2 || args[0] !== '--out-dir' || !args[1])) {
    throw new Error('Usage: node scripts/build-site-index.mjs [--out-dir <directory>]')
  }
  const output = args.length ? resolve(args[1]) : join(ROOT, 'public/data')
  const strict = process.env.CI || ['build', 'prebuild', 'build:pages'].includes(process.env.npm_lifecycle_event)
  let result
  try {
    result = await generate()
  } catch (error) {
    if (strict) throw error
    console.warn(`[site-index] ${error.message}; generating a pages-only index`)
    result = await minimal()
  }
  publish(output, result.files)
  console.log(`[site-index] entries ${JSON.stringify(result.counts)}; text ${result.textBytes} B`)
  for (const [name, data] of result.files) console.log(`[site-index] ${name}: ${data.length} B / ${gzipSync(data).length} B gzip`)
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(error => {
    console.error('[site-index]', error)
    process.exitCode = 1
  })
}
