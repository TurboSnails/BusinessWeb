import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { EXTRA_ROUTES, pageRoutes } from './prepare-pages.mjs'
import { loadSiteMapPaths, routeDirectory, routeDirectories } from './lib/site-routes.mjs'

const script = resolve('scripts/prepare-pages.mjs')

function run() {
  const dir = mkdtempSync(join(tmpdir(), 'pages-'))
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>spa</title>')
  execFileSync(process.execPath, [script], { cwd: dir })
  return dir
}

test('主导航的每个页面都有稳定入口（状态码 200，而不是靠 404.html 兜底）', () => {
  const dir = run()
  try {
    for (const route of ['invest', 'invest/ai-tools', 'ai/ai-skills', 'ai', 'life', 'about', 'first-book', 'grid-trading', 'grid-trading/records', 'watch', 'invest/verified', 'invest/factor-lab', 'candidates', 'dcf', 'jixing', 'invest/my-plan']) {
      const f = join(dir, 'dist', route, 'index.html')
      assert.ok(existsSync(f), route)
      assert.equal(readFileSync(f, 'utf8'), '<!doctype html><title>spa</title>', route)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('仍然生成 404.html 兜底（深层路径和未知路径）', () => {
  const dir = run()
  try {
    assert.ok(existsSync(join(dir, 'dist', '404.html')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('every site-map page gets a GitHub Pages entry', async () => {
  const paths = await loadSiteMapPaths()
  const routes = new Set(await pageRoutes())
  assert.ok(paths.length > 50, `site map looks truncated: ${paths.length} paths`)
  const missing = paths.filter(path => {
    const directory = routeDirectory(path)
    return directory !== null && !routes.has(directory)
  })
  assert.deepEqual(missing, [])
  // 曾经 404 的页面
  for (const route of ['watch', 'invest/verified', 'invest/factor-lab', 'candidates', 'dcf', 'jixing', 'invest/my-plan']) {
    assert.ok(routes.has(route), route)
  }
})

test('extra routes outside the site map are kept', async () => {
  const routes = new Set(await pageRoutes())
  for (const route of EXTRA_ROUTES) assert.ok(routes.has(route), route)
})

test('static tools, notes, external links and the home page get no entry', () => {
  for (const path of ['/', '/index-panorama/', '/index-panorama/#/index/000300.SH', '/train', '/train/', '/train/lab/etf-review/', '/note/lab/grid-trading/', 'https://example.com/x', '//cdn.example.com/x']) {
    assert.equal(routeDirectory(path), null, path)
  }
  assert.equal(routeDirectory('/future-trends?tab=solid-state'), 'future-trends')
  assert.equal(routeDirectory('/invest/strategy/'), 'invest/strategy')
  assert.equal(routeDirectory('/trainer'), 'trainer')
  assert.deepEqual(routeDirectories(['/a', '/a/', '/b'], ['a', 'c']), ['a', 'b', 'c'])
})
