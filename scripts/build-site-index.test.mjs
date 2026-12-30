import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { markdownSections } from './lib/site-index-markdown.mjs'

const output = mkdtempSync(join(tmpdir(), 'businessweb-site-index-'))
const build = () => execFileSync(process.execPath, ['scripts/build-site-index.mjs', '--out-dir', output], {
  env: { ...process.env, CI: 'true' },
  encoding: 'utf8',
})
const bytes = file => readFileSync(join(output, file))
const json = file => JSON.parse(bytes(file))
let index
let shards

before(() => {
  writeFileSync(join(output, 'site-text-obsolete.json'), '{}')
  build()
  index = json('site-index.json')
  shards = index.text.map(({ file }) => json(file))
})
after(() => rmSync(output, { recursive: true, force: true }))

test('public sources have coverage and canonical deep links', () => {
  const minimum = { page: 65, tab: 75, chapter: 55, section: 200, note: 80, master: 9, study: 70, strategy: 9, 'trend-company': 640, 'solid-company': 68, ai: 14 }
  for (const [kind, count] of Object.entries(minimum)) {
    assert.ok(index.entries.filter(e => e.k === kind).length >= count, kind)
  }
  for (const path of [
    '/market-mood/lhb', '/ths-mood/cbond', '/jixing/signals', '/invest/macro-masters?view=top',
    '/research-notes?tab=companies&m=ndx', '/research-notes?tab=notes&n=v6',
    '/invest/blogger-views/jinrongjie-xiaolongnv', '/future-trends?tab=solid-state',
  ]) assert.ok(index.entries.some(e => e.u === path), path)
  assert.deepEqual(index.entries.find(e => e.u === '/market-mood/lhb')?.p, 'lhb')
  assert.match(index.generatedAt, /^\d{4}-\d{2}-\d{2}$/)
})

test('investment search preserves the parent page for tabs and nested platform segments', () => {
  const ai = '/invest/ai-token-economics'
  for (const [parent, count] of [[ai, 11], ['/invest/narrative', 7], ['/invest/fundamental-quant', 5]]) {
    const tabs = index.entries.filter(e => e.k === 'tab' && index.entries[e.up]?.u === parent)
    assert.equal(tabs.length, count, parent)
  }
  for (const seg of ['inference', 'data']) {
    const parent = ai + '?tab=middle'
    const child = index.entries.find(e => e.u === parent + '&seg=' + seg)
    assert.equal(index.entries[child?.up]?.u, parent, seg)
  }
})

test('index panorama lists every packaged index as a direct full-page entry under its parent', async () => {
  const { readIndexPanorama } = await import('./lib/index-panorama-catalog.mjs')
  const rows = readIndexPanorama(resolve('.'))
  const parentIndex = index.entries.findIndex(e => e.u === '/index-panorama/')
  assert.ok(parentIndex >= 0 && rows.length > 0)
  const parent = index.entries[parentIndex]
  const entries = index.entries.filter(e => e.u.startsWith('/index-panorama/#/index/'))
  assert.equal(entries.length, rows.length)
  assert.equal(new Set(entries.map(e => e.u)).size, rows.length)
  assert.equal(new Set(entries.map(e => e.t)).size, rows.length)
  for (const row of rows) {
    const entry = entries.find(e => e.u === `/index-panorama/#/index/${encodeURIComponent(row.code)}`)
    assert.ok(entry, row.code)
    assert.equal(entry.t, `${row.name}（${row.code}）`)
    assert.deepEqual([entry.k, entry.c, entry.f, index.entries[entry.up]?.u], ['tab', parent.c, 1, '/index-panorama/'])
  }
  // 中证与申万的同名行业：数据包显示名已带「中证」「申万」前缀区分（2026-12-15 上游改名），说明里分别注明编制方
  for (const [name, csi, sw] of [['食品饮料', '930653.CSI', '801120.SI'], ['有色金属', '000819.SH', '801050.SI']]) {
    const csiEntry = entries.find(e => e.t === `中证${name}（${csi}）`)
    const swEntry = entries.find(e => e.t === `申万${name}（${sw}）`)
    assert.ok(csiEntry && swEntry, name)
    assert.ok(swEntry.s.includes('申万一级行业') && csiEntry.s.includes('中证'), name)
  }
  for (const code of ['000300.SH', '399006.SZ', 'HSI.HK', 'SPX.US', '801010.SI', 'H30184.CSI']) {
    assert.ok(entries.some(e => e.t.includes(code)), code)
  }
})

test('private routes and editorial book sources are absent from entries and shards', () => {
  const pattern = /^\/(?:knowledge(?:[/?#]|$)|life\/my-analysis|blog\/write|grid-trading\/records\/|research-notes\/company\/)|(?:#owner-sync|\/edit|\.zip)(?:[?#]|$)|审稿建议|修订记录/
  for (const path of [...index.entries.map(e => e.u), ...shards.flatMap(s => s.chunks.flatMap(c => [c.e, c.u ?? '']))]) {
    assert.doesNotMatch(decodeURIComponent(path), pattern)
  }
  assert.ok(index.entries.some(e => e.u === '/watch'))
})

test('book anchors match reader section numbering and chunks include market-merged research', () => {
  const chapter = '/first-book/read/' + encodeURIComponent('第26章-公司.md')
  const chunks = shards.find(s => s.kind === 'chapter').chunks.filter(c => c.e === chapter)
  assert.ok(chunks.some(c => !c.u))
  assert.match(chunks.find(c => c.u === chapter + '#chapter-section-0').h, /26\.1/)
  assert.match(chunks.find(c => c.u === chapter + '#chapter-section-7').h, /26\.8/)
  const nasdaq = shards.find(s => s.chunks.some(c => c.e.startsWith('/research-notes/ndx/')))
  assert.ok(nasdaq.chunks.some(c => c.e.startsWith('/research-notes/ndx/') && c.t && c.x))
})

test('markdown keeps visible table text and links, with H3 inheriting the book H2 anchor', () => {
  const markdown = [
    '# Chapter', 'Introduction', '## First', '### Child', '',
    '<!-- internal comment -->', '', '```', 'code block', '```', '',
    '| name | details |', '| -- | -- |', '| [visible](../notes/example.md) | ![image alt](/x.png) |',
  ].join('\n')
  const { sections, links } = markdownSections(markdown, true)
  assert.deepEqual(sections.map(({ anchor }) => anchor), [undefined, 'chapter-section-0', 'chapter-section-0'])
  assert.match(sections[2].text, /name details\nvisible/)
  assert.doesNotMatch(sections[2].text, /internal comment|code block|image alt|--/)
  assert.deepEqual(links, ['../notes/example.md'])
})

test('graph endpoints, shard references and budgets are valid', () => {
  const ids = new Set(index.entries.map(e => e.id))
  const companies = new Set(shards.filter(s => s.kind === 'company').flatMap(s => s.chunks.map(c => c.e)))
  assert.equal(ids.size, index.entries.length)
  const clusters = new Set(index.clusters.map(c => c.id))
  for (const entry of index.entries) {
    assert.ok(clusters.has(entry.c))
    if (entry.up !== undefined) assert.ok(index.entries[entry.up])
  }
  assert.ok(index.edges.length > 0)
  for (const [a, b] of index.edges) assert.ok(index.entries[a] && index.entries[b] && a < b)
  const bookPair = ['专题-一家公司从研究到决定.md', '第26章-公司.md']
    .map(file => index.entries.findIndex(e => e.u === '/first-book/read/' + encodeURIComponent(file)))
    .sort((a, b) => a - b)
  assert.ok(index.edges.some(([a, b]) => a === bookPair[0] && b === bookPair[1]), 'chapter cross-reference')
  assert.ok(index.companyEdges.length > 0)
  for (const [a, path] of index.companyEdges) {
    assert.equal(index.entries[a].k, 'trend-company')
    assert.ok(companies.has(path), path)
  }
  assert.ok(gzipSync(bytes('site-index.json')).length <= 150_000)
  let textBytes = 0
  for (const [i, shard] of shards.entries()) {
    assert.equal(shard.chunks.length, index.text[i].chunks)
    assert.ok(bytes(index.text[i].file).length <= 1_500_000)
    for (const chunk of shard.chunks) {
      assert.ok(chunk.x.length > 0 && chunk.x.length <= 1200, chunk.e)
      assert.ok(ids.has(chunk.e) || companies.has(chunk.e), chunk.e)
      textBytes += Buffer.byteLength(chunk.x)
    }
  }
  assert.ok(textBytes <= 6_000_000, `${textBytes} B`)
})

test('rerunning generates the same bytes and removes stale shards', () => {
  const hash = () => createHash('sha256').update(Buffer.concat(readdirSync(output).filter(name => name.endsWith('.json')).sort().map(bytes))).digest('hex')
  assert.ok(!readdirSync(output).includes('site-text-obsolete.json'))
  const before = hash()
  build()
  assert.equal(hash(), before)
})

test('正文筛选表与清单逐项对应，独立于首屏索引', () => {
  assert.match(index.textFilter, /^site-text-pairs-[a-f0-9]{16}\.json$/)
  const filters = json(index.textFilter)
  assert.deepEqual(Object.keys(filters), index.text.map(ref => ref.file))
  assert.ok(bytes(index.textFilter).length < 150_000)
  for (const data of Object.values(filters)) assert.equal(Buffer.from(data, 'base64').length, 8192)
})

test('Pages creates direct entries for search hits without copying static tools', () => {
  const directory = mkdtempSync(join(tmpdir(), 'businessweb-search-pages-'))
  try {
    const dist = join(directory, 'dist')
    const data = join(dist, 'data')
    mkdirSync(data, { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>SPA</title>')
    copyFileSync(join(output, 'site-index.json'), join(data, 'site-index.json'))
    writeFileSync(join(data, 'company-index.json'), JSON.stringify({ items: [{ m: 'ndx', c: 'NDX.TEST' }] }))
    execFileSync(process.execPath, [resolve('scripts/prepare-pages.mjs')], { cwd: directory })
    for (const path of ['explore', 'market-mood/lhb', 'first-book/read/第26章-公司.md', 'research-notes/ndx/NDX.TEST']) {
      assert.ok(existsSync(join(dist, path, 'index.html')), path)
    }
    assert.ok(index.entries.filter(e => e.k === 'note').every(e => existsSync(join(dist, e.u, 'index.html'))))
    for (const path of ['train', 'index-panorama', 'note']) assert.ok(!existsSync(join(dist, path, 'index.html')), path)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
