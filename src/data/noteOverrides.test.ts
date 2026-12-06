import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyNoteRating, noteOverrideFor, noteOverrideKeys } from './noteOverrides'
import { resolveMarket } from './companyCore'

const refs = (JSON.parse(readFileSync(join(process.cwd(), 'public/data/company-refs.json'), 'utf8')) as {
  items: Record<string, { r?: string }>
}).items

describe('专题笔记评级进公司库（列表、筛选、company-refs 与公司页同一口径）', () => {
  it('company-refs.json：每条有笔记评级、且公司库里有页面的公司，评级等于笔记评级', () => {
    const checked: string[] = []
    for (const key of noteOverrideKeys()) {
      const [m, c] = key.split(':')
      const o = noteOverrideFor(m, c)!
      if (!o.rating || !refs[key]) continue
      expect(refs[key].r, key).toBe(o.rating)
      checked.push(key)
    }
    expect(checked.length).toBeGreaterThan(30)
  })

  it('笔记评级只指 H 股 / ADS 的 A 股：company-refs 保留公司库评级，不套笔记', () => {
    for (const key of ['cn:688981', 'cn:688347', 'cn:688235', 'cn:600276']) {
      const [m, c] = key.split(':')
      expect(noteOverrideFor(m, c)!.rating).toBeNull()
      expect(refs[key]?.r).toBeTruthy()
    }
  })

  it('applyNoteRating：换成笔记评级、原评级留在 libraryRating，幂等；无覆盖或只指另一地上市时原样返回', () => {
    const lib = { market: 'cn', code: '300124', rating: '观察' }
    const once = applyNoteRating(lib)
    expect(once).toMatchObject({ rating: '高质量不追价', libraryRating: '观察' })
    expect(applyNoteRating(once)).toBe(once)
    expect(applyNoteRating({ ...once, rating: '观察' })).toMatchObject({ rating: '高质量不追价', libraryRating: '观察' })
    const none = { market: 'cn', code: '600519', rating: '观察' }
    expect(applyNoteRating(none)).toBe(none)
    const aShare = { market: 'cn', code: '688981', rating: '观察' }
    expect(applyNoteRating(aShare)).toBe(aShare)
  })

  it('公司库合并（resolveMarket）输出笔记评级', async () => {
    const { base } = await resolveMarket('cn', { codes: ['300124', '688981'] })
    expect(base.find(c => c.code === '300124')).toMatchObject({ rating: '高质量不追价', libraryRating: '观察' })
    expect(base.find(c => c.code === '688981')?.libraryRating).toBeUndefined()
  })
})
