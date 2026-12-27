import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { shortTermReportsPlugin } from '../vite-plugins/shortTermReports.mjs'

test('两站的短线报告、交互图与仓库附件都有对应目标', () => {
  const pages = new Map()
  shortTermReportsPlugin().generateBundle.call({
    emitFile({ fileName, source }) {
      assert.match(fileName, /^research\/short-term\/.+\.html$/)
      pages.set(fileName, source)
    },
  })
  const latest = pages.get('research/short-term/short-term-review-2026-12-26.html')
  assert.match(latest, /L-263/)
  assert.match(latest, /href="short-term-north-holdings-2026-12-26\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-north-holdings-2026-12-26/viewer.html'), /href="RESULTS.html"/)
  const review = pages.get('research/short-term/short-term-review-2026-12-27.html')
  assert.match(review, /href="short-term-meal-2026-12-27\/viewer.html"/)
  assert.match(review, /href="short-term-seats-2026-12-27\/viewer.html"/)
  assert.match(pages.get('research/short-term/short-term-seats-2026-12-27/viewer.html'), /href="RESULTS.html"/)
  assert.match(pages.get('research/short-term/short-term-meal-2026-12-27/viewer.html'), /href="RESULTS.html"/)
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
