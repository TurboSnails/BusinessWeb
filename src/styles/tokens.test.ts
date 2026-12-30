import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8')
const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')

const TOKENS: Record<string, string> = {
  '--bg-primary': '#F5F7FA',
  '--bg-card': '#FFFFFF',
  '--text-primary': '#192334',
  '--text-secondary': '#536176',
  '--accent': '#1263CD',
  '--sun': '#FFB938',
  '--accent-warm': '#C76F00',
  '--border-subtle': '#E0E6EF',
  '--up': '#CC2F36',
  '--down': '#14794F',
}

describe('设计变量', () => {
  for (const [name, value] of Object.entries(TOKENS)) {
    it(`${name} = ${value}`, () => {
      const re = new RegExp(`${name}\\s*:\\s*${value}`, 'i')
      expect(css).toMatch(re)
    })
  }

  it('夜间配色把底色、文字、主色、涨跌都重新给了一遍', () => {
    const dark = css.match(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/)![1]
    for (const name of Object.keys(TOKENS)) expect(dark, name).toContain(`${name}:`)
    for (const name of ['--on-accent', '--accent-ink', '--border-soft', '--up-ink', '--down-ink', '--wash', '--shade']) expect(dark, name).toContain(`${name}:`)
  })

  it('旧变量 --system-blue 映射到主色，老页面自动换肤', () => {
    expect(css).toMatch(/--system-blue\s*:\s*var\(--accent\)/)
  })

  it('不再使用玻璃拟态 backdrop-filter', () => {
    expect(css).not.toMatch(/backdrop-filter\s*:\s*blur/)
  })

  it('index.html 为Live并启用 viewport-fit=cover', () => {
    expect(html).toContain('<title>Live')
    expect(html).toContain('viewport-fit=cover')
  })
})
