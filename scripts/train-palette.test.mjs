// Train 策略构建时换色 / 改名（train/notes-site/theme/palette.mjs）的边界检查
import test from 'node:test'
import assert from 'node:assert/strict'
import { recolor, relabel, HEX_MAP } from '../train/notes-site/theme/palette.mjs'

test('Tailwind 色值换成主站色板，大小写都认', () => {
  assert.equal(recolor('color:#0369a1;border:1px solid #E2E8F0'), 'color:#4B6A55;border:1px solid #E6DFD0')
  assert.equal(recolor("fill='#dc2626' stroke=\"#16a34a\""), "fill='#C4503F' stroke=\"#3F9A62\"")
})

test('三位简写与带透明度的写法', () => {
  assert.equal(recolor('background:#fff'), 'background:#FFFDF8')
  assert.equal(recolor('box-shadow:0 0 0 3px #0369a126'), 'box-shadow:0 0 0 3px #4B6A5526')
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

test('界面文字「ETF 复盘」改叫「Train 策略」', () => {
  assert.equal(relabel('<a>← ETF 复盘</a> 请到「ETF 复盘」页'), '<a>← Train 策略</a> 请到「Train 策略」页')
})
