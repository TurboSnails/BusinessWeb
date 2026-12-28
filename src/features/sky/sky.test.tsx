import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { phaseAt, readMode, resolveSky, SKY_KEY, THEME_COLOR, writeMode, type SkyMode } from './sky'

const read = (file: string) => readFileSync(resolve(__dirname, '../../..', file), 'utf8')
const inline = (html: string) => html.match(/<script id="sky"[^>]*>([\s\S]*?)<\/script>/)![1]
const script = inline(read('index.html'))

function runInline(hour: number, mode: SkyMode, systemDark: boolean) {
  const root = { dataset: {} as Record<string, string> }
  const meta = { content: '' }
  class Clock { getHours() { return hour } }
  new Function('document', 'localStorage', 'matchMedia', 'Date', script)(
    { documentElement: root, querySelector: () => meta },
    { getItem: () => (mode === 'auto' ? null : mode) },
    () => ({ matches: systemDark }), Clock)
  return { sky: root.dataset.sky, theme: root.dataset.theme, color: meta.content }
}

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('天色', () => {
  it.each([[0, 'night'], [4, 'night'], [5, 'dawn'], [7, 'dawn'], [8, 'day'], [16, 'day'], [17, 'dusk'], [18, 'dusk'], [19, 'night'], [23, 'night']])('%i 点是 %s', (hour, phase) => {
    expect(phaseAt(hour)).toBe(phase)
  })

  it('固定白天时晚上也用浅色，固定夜里时中午也用深色，系统深色只影响自动', () => {
    expect(resolveSky('day', 23, true)).toEqual({ mode: 'day', phase: 'day', theme: 'light' })
    expect(resolveSky('night', 12, false)).toEqual({ mode: 'night', phase: 'night', theme: 'dark' })
    expect(resolveSky('auto', 12, true).theme).toBe('dark')
    expect(resolveSky('auto', 12, false).theme).toBe('light')
  })

  it('页面开头那段小脚本和这里的规则一个小时都不差', () => {
    for (let hour = 0; hour < 24; hour++) for (const mode of ['auto', 'day', 'night'] as const) for (const dark of [true, false]) {
      const want = resolveSky(mode, hour, dark)
      expect(runInline(hour, mode, dark), `${hour} 点 ${mode} ${dark}`).toEqual({
        sky: want.phase, theme: want.theme, color: THEME_COLOR[want.theme === 'dark' ? 'dark' : want.phase],
      })
    }
  })

  it('两个独立站点用的是同一段脚本', () => {
    const squash = (s: string) => s.replace(/\s+/g, ' ').trim()
    for (const file of ['public/index-panorama/index.html', 'train/notes-site/src/layouts/Base.astro']) {
      expect(squash(inline(read(file))), file).toBe(squash(script))
    }
  })

  it('浏览器地址栏的颜色就是页面底色', () => {
    const css = read('src/index.css')
    for (const color of Object.values(THEME_COLOR)) expect(css).toContain(`--bg-primary: ${color}`)
  })

  it('存取选择；浏览器不让存时按自动处理', () => {
    writeMode('night')
    expect(readMode()).toBe('night')
    writeMode('auto')
    expect(localStorage.getItem(SKY_KEY)).toBeNull()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(readMode()).toBe('auto')
  })
})
