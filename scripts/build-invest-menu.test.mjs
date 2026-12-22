import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { OUT_DIR, render } from './build-invest-menu.mjs'

test('独立页面的投资菜单与站点地图、图标和样式一致（不一致就重跑 node scripts/build-invest-menu.mjs）', async () => {
  for (const [name, text] of Object.entries(await render())) assert.equal(readFileSync(join(OUT_DIR, name), 'utf8'), text, name)
})

test('两个独立页面都接了菜单，标的是站点地图里的入口', async () => {
  const { 'menu.js': js } = await render()
  const pano = readFileSync(new URL('../public/index-panorama/index.html', import.meta.url), 'utf8')
  const train = readFileSync(new URL('../train/notes-site/src/layouts/Base.astro', import.meta.url), 'utf8')
  for (const [html, path] of [[pano, '/invest/index-valuation'], [train, '/train/']]) {
    assert.ok(html.includes('data-invest-rail') && html.includes('data-invest-open'))
    assert.ok(html.includes(`data-current="${path}"`))
    assert.ok(js.includes(`["${path}",`), path)
  }
})
