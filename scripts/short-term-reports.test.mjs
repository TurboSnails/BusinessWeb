import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { shortTermReportsPlugin, longTermReportsPlugin } from '../vite-plugins/shortTermReports.mjs'
import { shortTermArchive } from './short-term-archive.mjs'

test('分类总览和两张 CSV 与登记簿及页面分组一致', () => {
  for (const [file, content] of Object.entries(shortTermArchive())) {
    assert.ok(readFileSync('docs/research/' + file, 'utf8') === content,
      file + ' 需要更新，请运行 node scripts/short-term-archive.mjs')
  }
})

test('两站的短线报告、交互图与仓库附件都有对应目标', () => {
  const pages = new Map()
  shortTermReportsPlugin().generateBundle.call({
    emitFile({ fileName, source }) {
      assert.match(fileName, /^research\/short-term\/.+\.(?:html|csv)$/)
      pages.set(fileName, source)
    },
  })
  const catalog = JSON.parse(readFileSync('src/features/short-term-theme/reports.json', 'utf8'))
  const index = pages.get('research/short-term/short-term-index.html')
  for (const file of ['short-term-groups.csv', 'short-term-studies.csv']) {
    assert.ok(index.includes('href="' + file + '"'))
    assert.equal(pages.get('research/short-term/' + file), readFileSync('docs/research/' + file, 'utf8'))
  }
  const ledger = readFileSync('docs/research/LEDGER.md', 'utf8').split('\n')
  const finished = readdirSync('docs/research').filter(dir =>
    dir.startsWith('short-term-') && existsSync('docs/research/' + dir + '/RESULTS.md'))
  const listed = new Set(Object.values(catalog).map(report => report.dir))
  assert.deepEqual(finished.filter(dir => !listed.has(dir)), [], '已完成的短线报告需要归入策略分类')
  const expected = new Set()
  for (const [id, { title, dir, chart, supplements = [] }] of Object.entries(catalog)) {
    const line = ledger.find(row => row.startsWith(`| L-${id} |`))
    assert.ok(line?.includes(`[${title}](${dir}/`), `L-${id} 登记簿和目录应一致`)
    const folder = 'research/short-term/' + dir + '/'
    expected.add(folder + 'RESULTS.html')
    assert.ok(pages.has(folder + 'RESULTS.html'), dir)
    assert.ok(index.includes('href="' + dir + '/RESULTS.html">L-' + id + ' ' + title + '</a>'), dir)
    assert.ok(readFileSync('docs/research/' + dir + '/PLAN.md', 'utf8').length > 0)
    if (chart) {
      expected.add(folder + chart)
      assert.ok(pages.has(folder + chart), dir)
      assert.ok(index.includes('href="' + dir + '/' + chart + '"'), dir)
    }
    for (const item of supplements) {
      const path = item.path.replace(/\.md$/, '.html')
      expected.add(folder + path)
      assert.ok(index.includes(`href="${dir}/${path}">${item.title}</a>`))
      assert.ok(pages.get(folder + 'RESULTS.html').includes(`href="${path}"`))
      const page = pages.get(folder + path)
      assert.ok(page.includes('<h1>L-' + id) && page.includes('<table>'))
      const back = page.match(/href="([^"]+)">返回本项回测报告/)[1]
      assert.equal(new URL(back, 'https://site.test/' + folder + path).pathname, '/' + folder + 'RESULTS.html')
    }
  }
  assert.deepEqual(new Set([...pages.keys()].filter(name => name.split('/').length > 3)), expected)
  const latest = pages.get('research/short-term/short-term-review-2026-12-26.html')
  assert.match(latest, /L-263/)
  assert.match(latest, /href="short-term-north-holdings-2026-12-26\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-north-holdings-2026-12-26/viewer.html'), /href="RESULTS.html"/)
  const review = pages.get('research/short-term/short-term-review-2026-12-27.html')
  assert.match(review, /href="short-term-meal-2026-12-27\/viewer.html"/)
  assert.match(review, /href="short-term-seats-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-seats-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(pages.get('research/short-term/short-term-meal-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cny-rebound-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cny-rebound-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-vvix-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-vvix-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cb-put-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cb-put-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cb-turnover-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cb-turnover-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-ex-cash-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-ex-cash-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-preview-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-preview-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-weekend-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-weekend-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cb-capital-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cb-capital-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-asia-closed-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-asia-closed-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-annual-letter-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-annual-letter-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-funding-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-funding-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-bybit-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-bybit-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-ecb-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-ecb-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-resume-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-resume-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-quarterly-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-quarterly-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-award-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-award-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cb-pause-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cb-pause-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-vx-curve-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-vx-curve-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-parity-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-parity-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-uncap-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-uncap-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-pledge-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-pledge-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-tet-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-tet-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cny-nav-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cny-nav-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-oil-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-oil-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-cb-sale-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-cb-sale-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-repo-fill-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-repo-fill-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-perp-gap-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-perp-gap-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-drug-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-drug-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(review, /href="short-term-tw-replica-2026-12-27\/viewer.html"/)
  const comparison = pages.get('research/short-term/short-term-tw-replica-2026-12-27/viewer.html')
  assert.match(comparison, /href="RESULTS.html"/)
  assert.match(comparison, /href="\.\.\/short-term-tw-flow-2026-12-26\/RESULTS.html"/)
  assert.doesNotMatch(comparison, /__DATA__/)
  assert.match(review, /href="short-term-funding-risk-2026-12-27\/viewer.html"/)
  const risk = pages.get('research/short-term/short-term-funding-risk-2026-12-27/viewer.html')
  assert.match(risk, /href="RESULTS.html"/)
  assert.doesNotMatch(risk, /__BOOKS__/)
  assert.match(review, /href="short-term-grants-2026-12-27\/viewer.html"/)
  const grants = pages.get('research/short-term/short-term-grants-2026-12-27/viewer.html')
  assert.match(grants, /href="RESULTS.html"/)
  assert.doesNotMatch(grants, /__ROWS__/)
  assert.match(review, /href="short-term-fed-eve-2026-12-27\/viewer.html"/)
  const fed = pages.get('research/short-term/short-term-fed-eve-2026-12-27/viewer.html')
  assert.match(fed, /href="RESULTS.html"/)
  assert.doesNotMatch(fed, /__EVENTS__/)
  assert.match(review, /href="short-term-funding-sync-2026-12-27\/viewer.html"/)
  const sync = pages.get('research/short-term/short-term-funding-sync-2026-12-27/viewer.html')
  assert.match(sync, /href="RESULTS.html"/)
  assert.doesNotMatch(sync, /__DATA__/)
  assert.match(review, /href="short-term-subsidy-2026-12-27\/viewer.html"/)
  const subsidy = pages.get('research/short-term/short-term-subsidy-2026-12-27/viewer.html')
  assert.match(subsidy, /href="RESULTS.html"/)
  assert.doesNotMatch(subsidy, /__ROWS__/)
  assert.match(review, /href="short-term-hk-disclosure-2026-12-27\/viewer.html"/)
  const alerts = pages.get('research/short-term/short-term-hk-disclosure-2026-12-27/viewer.html')
  assert.match(alerts, /href="RESULTS.html"/)
  assert.doesNotMatch(alerts, /__ROWS__/)
  assert.match(review, /href="short-term-transfer-2026-12-27\/viewer.html"/)
  const transfer = pages.get('research/short-term/short-term-transfer-2026-12-27/viewer.html')
  assert.match(transfer, /href="RESULTS.html"/)
  assert.doesNotMatch(transfer, /__ROWS__/)
  const today = pages.get('research/short-term/short-term-review-2026-12-28.html')
  for (const id of [326, 327, 328, 329, 330, 331, 332, 333, 334, 335, 336, 337, 338, 339, 340, 341, 342, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 353, 354, 355, 356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366, 367, 368, 369, 370, 371, 372, 373, 374, 375, 376]) {
    const path = catalog[id].dir + '/viewer.html'
    assert.ok(today.includes('href="' + path + '"'))
    const chart = pages.get('research/short-term/' + path)
    assert.match(chart, /href="RESULTS.html"/)
    assert.doesNotMatch(chart, /__(?:DATA|ROWS)__/)
  }
  const position = catalog[377].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + position + '"'))
  const viewer = pages.get('research/short-term/' + position)
  assert.match(viewer, /href="RESULTS.html"/)
  assert.doesNotMatch(viewer, /__DATA__/)
  const stale = catalog[378].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + stale + '"'))
  const comparison378 = pages.get('research/short-term/' + stale)
  assert.match(comparison378, /href="RESULTS.html"/)
  assert.doesNotMatch(comparison378, /__DATA__/)
  const concentration = catalog[379].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + concentration + '"'))
  const comparison379 = pages.get('research/short-term/' + concentration)
  assert.match(comparison379, /href="RESULTS.html"/)
  assert.match(comparison379, /定位最低点/)
  assert.doesNotMatch(comparison379, /__DATA__/)
  const oil380 = catalog[380].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + oil380 + '"'))
  const capacity380 = pages.get('research/short-term/' + oil380)
  assert.match(capacity380, /href="RESULTS.html"/)
  assert.match(capacity380, /单日最多占全天成交量/)
  assert.doesNotMatch(capacity380, /__DATA__/)
  const nikkei381 = catalog[381].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + nikkei381 + '"'))
  const execution381 = pages.get('research/short-term/' + nikkei381)
  assert.match(execution381, /href="RESULTS.html"/)
  assert.match(execution381, /收盘前可成交时段/)
  assert.doesNotMatch(execution381, /__DATA__/)
  const penalty382 = catalog[382].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + penalty382 + '"'))
  const stages382 = pages.get('research/short-term/' + penalty382)
  assert.match(stages382, /href="RESULTS.html"/)
  assert.match(stages382, /一年内未匹配到告知/)
  assert.match(stages382, /1213974031.PDF/)
  assert.doesNotMatch(stages382, /__ROWS__/)
  const pause383 = catalog[383].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + pause383 + '"'))
  const bond383 = pages.get('research/short-term/' + pause383)
  assert.match(bond383, /href="RESULTS.html"/)
  assert.match(bond383, /当时已上市的最近十只/)
  assert.match(bond383, /1205219054.PDF/)
  assert.doesNotMatch(bond383, /__DATA__/)
  assert.ok(pages.get('research/short-term/' + catalog[354].dir + '/RESULTS.html').includes('../' + catalog[383].dir + '/RESULTS.html'))
  const strike384 = catalog[384].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + strike384 + '"'))
  const bond384 = pages.get('research/short-term/' + strike384)
  assert.match(bond384, /href="RESULTS.html"/)
  assert.match(bond384, /申购前能看到什么/)
  assert.match(bond384, /1205184093.PDF/)
  assert.doesNotMatch(bond384, /__DATA__/)
  const clock385 = catalog[385].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + clock385 + '"'))
  const dividend385 = pages.get('research/short-term/' + clock385)
  assert.match(dividend385, /href="RESULTS.html"/)
  assert.match(dividend385, /去掉节税额/)
  assert.match(dividend385, /2022-08-01/)
  assert.doesNotMatch(dividend385, /__DATA__/)
  const frequency386 = catalog[386].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + frequency386 + '"'))
  const incidence386 = pages.get('research/short-term/' + frequency386)
  assert.match(incidence386, /href="RESULTS.html"/)
  assert.match(incidence386, /同一策略，换个建仓日/)
  assert.match(incidence386, /高派息池 · 满月/)
  assert.doesNotMatch(incidence386, /__DATA__/)
  for (const [id, control] of [[401, /id="reserve"/], [402, /落后股成交较少/], [404, /id="below"/], [406, /信号日异常价差/], [408, /相似股票/], [410, /id="orders"/], [412, /id="episode"/], [414, /id="case"/]]) {
    const path = catalog[id].dir + '/viewer.html'
    assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + path + '"'))
    const viewer = pages.get('research/short-term/' + path)
    assert.match(viewer, /href="RESULTS.html"/)
    assert.doesNotMatch(pages.get('research/short-term/' + catalog[id].dir + '/RESULTS.html'), /<title>[^<]*labkit/)
    assert.match(viewer, control)
    assert.doesNotMatch(viewer, /__DATA__/)
  }
  const brazil398 = catalog[398].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + brazil398 + '"'))
  const brazilPage = pages.get('research/short-term/' + brazil398)
  assert.match(brazilPage, /href="RESULTS.html"/)
  assert.match(brazilPage, /十日反复出现/)
  assert.doesNotMatch(brazilPage, /__DATA__/)
  const limit394 = catalog[394].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + limit394 + '"'))
  const limitPage = pages.get('research/short-term/' + limit394)
  assert.match(limitPage, /href="RESULTS.html"/)
  assert.match(limitPage, /仅碰价日的假设成交率/)
  assert.doesNotMatch(limitPage, /__DATA__/)
  const timing390 = catalog[390].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + timing390 + '"'))
  assert.match(pages.get('research/short-term/' + timing390), /href="RESULTS.html"/)
  const fund387 = catalog[387].dir + '/viewer.html'
  assert.ok(pages.get('research/short-term/short-term-review-2026-12-29.html').includes('href="' + fund387 + '"'))
  const visit387 = pages.get('research/short-term/' + fund387)
  assert.match(visit387, /href="RESULTS.html"/)
  assert.match(visit387, /回访叠加阴缩阳放/)
  assert.match(visit387, /剔除 2015 年/)
  assert.doesNotMatch(visit387, /__DATA__/)
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 20_000_000 }).split('\0'))
  const repo = /^\/TurboSnails\/BusinessWeb\/(blob|tree)\/main\/(.+)$/
  for (const [name, html] of pages) {
    for (const [, href] of html.matchAll(/<a\b[^>]*?\shref=["']([^"']+)["']/gi)) {
      for (const base of ['/', '/BusinessWeb/']) {
        const url = new URL(href, 'https://site.test' + base + name)
        if (url.host === 'site.test') {
          assert.ok(url.pathname.startsWith(base))
          const path = url.pathname.slice(base.length)
          assert.ok(path === 'invest/short-term-theme/' || pages.has(path), name + ' → ' + href)
        } else if (url.hostname === 'github.com' && repo.test(url.pathname)) {
          const [, kind, raw] = repo.exec(url.pathname)
          const path = decodeURIComponent(raw)
          const found = kind === 'tree' ? [...tracked].some(file => file.startsWith(path)) : tracked.has(path)
          assert.ok(found, name + ' → ' + href)
        }
      }
    }
  }
})

test('中长线的方案和报告各有独立地址，返回中长线页签', () => {
  const pages = new Map()
  longTermReportsPlugin().generateBundle.call({
    emitFile({ fileName, source }) { pages.set(fileName, source) },
  })
  for (const dir of ['long-term-2026-12-29', 'long-term-domestic-2026-12-29', 'long-term-currency-2026-12-29', 'long-term-currency-transfer-2026-12-29', 'long-term-currency-etf-2026-12-29', 'long-term-allocation-2026-12-29', 'long-term-diversification-2026-12-29', 'long-term-structure-2026-12-29']) {
    const folder = 'research/long-term/' + dir + '/'
    const report = pages.get(folder + 'RESULTS.html')
    const plan = pages.get(folder + 'PLAN.html')
    assert.match(report, /href="PLAN.html"/)
    assert.match(plan, /href="RESULTS.html"/)
    for (const html of [report, plan]) {
      assert.ok(html.includes('href="../../../invest/strategy-lab/?tab=long"'))
      assert.doesNotMatch(html, /短线策略回测与情绪分/)
    }
  }
})
