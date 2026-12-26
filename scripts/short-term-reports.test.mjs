import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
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
  const repo = '/TurboSnails/BusinessWeb/blob/main/'
  for (const [name, html] of pages) {
    for (const [, href] of html.matchAll(/<a\b[^>]*?\shref=["']([^"']+)["']/gi)) {
      for (const base of ['/', '/BusinessWeb/']) {
        const url = new URL(href, 'https://site.test' + base + name)
        if (url.host === 'site.test') {
          assert.ok(url.pathname.startsWith(base))
          const path = url.pathname.slice(base.length)
          assert.ok(path === 'invest/short-term-theme/' || pages.has(path), name + ' → ' + href)
        } else if (url.hostname === 'github.com' && url.pathname.startsWith(repo)) {
          assert.ok(existsSync(decodeURIComponent(url.pathname.slice(repo.length))), name + ' → ' + href)
        }
      }
    }
  }
})
