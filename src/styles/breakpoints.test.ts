import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BREAKPOINTS, LEGACY_BREAKPOINTS, MQ } from './breakpoints'

const SRC = resolve(__dirname, '..')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return walk(p)
    return /\.(css|tsx?)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : []
  })
}

/** 每个 @media 条件里的 min/max-width 像素值 → 用到它的文件 */
function mediaWidths(): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>()
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8')
    for (const cond of text.match(/@media[^{]*/g) ?? []) {
      for (const m of cond.matchAll(/(?:min|max)-width:\s*(\d+)px/g)) {
        const v = Number(m[1])
        if (!out.has(v)) out.set(v, new Set())
        out.get(v)!.add(file.slice(SRC.length + 1))
      }
    }
  }
  return out
}

describe('响应式断点', () => {
  const tokens = Object.values(BREAKPOINTS)
  const allowed = new Set<number>([...tokens, ...tokens.map(v => v - 1), ...LEGACY_BREAKPOINTS])
  const used = mediaWidths()

  it('@media 只用标准档（或登记过的旧值），新代码不再添新断点', () => {
    const stray = [...used.entries()].filter(([v]) => !allowed.has(v)).map(([v, files]) => `${v}px: ${[...files].join(', ')}`)
    expect(stray).toEqual([])
  })

  it('旧值清单只留仍在用的（迁完一个就从 LEGACY_BREAKPOINTS 删掉）', () => {
    expect(LEGACY_BREAKPOINTS.filter(v => !used.has(v))).toEqual([])
  })

  it('matchMedia 查询串与档位一致', () => {
    expect(MQ.sm).toBe('(max-width: 640px)')
    expect(MQ.belowMd).toBe('(max-width: 767px)')
    expect(MQ.md).toBe('(min-width: 768px)')
  })
})
