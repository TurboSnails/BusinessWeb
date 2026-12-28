// Train 策略构建时换色 / 改名（train/notes-site/theme/palette.mjs）的边界检查
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { recolor, recolorCss, recolorFile, relabel, HEX_MAP, tailwindVarOverrides, nightSvgOverrides } from '../train/notes-site/theme/palette.mjs'

test('Tailwind 色值换成主站色板，大小写都认', () => {
  assert.equal(recolor('color:#0369a1;border:1px solid #E2E8F0'), 'color:#2A5198;border:1px solid #DBE3EE')
  assert.equal(recolor("fill='#dc2626' stroke=\"#16a34a\""), "fill='#CC2F36' stroke=\"#14794F\"")
})

test('三位简写与带透明度的写法', () => {
  assert.equal(recolor('background:#fff'), 'background:#FFFFFF')
  assert.equal(recolor('box-shadow:0 0 0 3px #0369a126'), 'box-shadow:0 0 0 3px #2A519826')
})

test('不碰选择器、实体、未登记色值和更长的十六进制串', () => {
  assert.equal(recolor("querySelector('#add')"), "querySelector('#add')")
  assert.equal(recolor('&#123; &#fff;'), '&#123; &#fff;')
  assert.equal(recolor('#123456 #0369a1ff00'), '#123456 #0369a1ff00')
})

test('映射表覆盖朋友页面最常用的颜色', () => {
  for (const hex of ['#94a3b8', '#64748b', '#0369a1', '#cbd5e1', '#475569', '#334155', '#f8fafc', '#e2e8f0', '#dc2626', '#0f172a']) {
    assert.ok(HEX_MAP.has(hex), hex)
  }
})

test('CSS 里换成变量，夜间色阶一覆盖就跟着变；白色按用途分', () => {
  assert.equal(recolorCss('.a:hover{color:#fff;background:#FFF;border:1px solid #e2e8f0}'), '.a:hover{color:var(--on-accent);background:var(--bg-card);border:1px solid var(--color-slate-200)}')
  assert.equal(recolorCss('#add-dialog{box-shadow:0 0 0 3px #0369a126;background:rgba(255,255,255,.88)}'),
    '#add-dialog{box-shadow:0 0 0 3px color-mix(in srgb, var(--color-sky-700) 15%, transparent);background:color-mix(in srgb, var(--bg-card) 88%, transparent)}')
})

test('SVG 属性和 JS 字符串仍是十六进制，夜里由按属性值匹配的样式接管', () => {
  assert.equal(recolorFile('<p style="color:#dc2626"></p><text fill="#94a3b8"/><style>p{color:#64748b}</style>', 'a.astro'),
    '<p style="color:var(--color-red-500)"></p><text fill="#656F8B"/><style>p{color:var(--color-slate-500)}</style>')
  assert.ok(nightSvgOverrides().includes("svg [fill='#656F8B' i]) { fill: var(--color-slate-400); }"))
})

test('界面文字「ETF 复盘」改叫「Train 策略」', () => {
  assert.equal(relabel('<a>← ETF 复盘</a> 请到「ETF 复盘」页'), '<a>← Train 策略</a> 请到「Train 策略」页')
})

test('Train 的 Tailwind 颜色表与主站主题一致', () => {
  const css = readFileSync(new URL('../train/notes-site/src/styles/our-theme.css', import.meta.url), 'utf8')
  const main = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.ok(css.includes(tailwindVarOverrides()))
  assert.ok(css.includes(nightSvgOverrides()))
  for (const key of ['bg-primary', 'bg-card', 'text-primary', 'text-secondary', 'accent', 'accent-warm', 'sun', 'border-subtle', 'up', 'down']) {
    // 浅色、夜间两份都要一致
    const declarations = main.match(new RegExp(`--${key}: [^;]+;`, 'g'))?.slice(0, 2)
    assert.ok(declarations?.length === 2 && declarations.every(d => css.includes(d)), key)
  }
})
