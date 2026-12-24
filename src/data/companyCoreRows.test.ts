import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveMarket } from './companyCore'
import { reviewedStudies } from './coverage202612/holdings'

/** 通用十列：code|name|batch|rating|price|scen|ratio|thesis|risk|next */
const PARSE_ROWS = /\bparse\(\s*'[^']+'\s*,\s*\w+\s*,\s*`([\s\S]*?)`\s*\)/g
const BATCH3 = [
  'GEHC', 'IDXX', 'MDT', 'PODD', 'RMD', 'RVTY', 'STE', 'SYK', 'ZBH',
  'ALGN', 'COO', 'SOLV', 'CRL',
] as const
/** 原稿十列未给赔率的 9 家：ratio 列必须留空，不回填旧数 */
const NO_CORE_RATIO = new Set(['GEHC', 'IDXX', 'MDT', 'PODD', 'RMD', 'RVTY', 'STE', 'SYK', 'ZBH'])

const parseRows = (src: string) =>
  [...src.matchAll(PARSE_ROWS)].flatMap(m =>
    m[1].split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//')).map(line => line.split('|')),
  )

describe('companyCore 通用十列', () => {
  const rows = parseRows(readFileSync(resolve('src/data/companyCore.ts'), 'utf8'))

  it('所有 parse 行恰好十列', () => {
    expect(rows.length).toBeGreaterThan(80)
    for (const cols of rows) {
      expect(cols.length, cols[0] || '(empty)').toBe(10)
      expect(cols[0]).toBeTruthy()
      expect(cols[3]).toBeTruthy()
    }
  })

  it('医疗第3批：列位正确；原稿无赔率的 9 家 ratio 留空', () => {
    const by = new Map(rows.map(c => [c[0], c]))
    for (const code of BATCH3) {
      const cols = by.get(code)
      expect(cols, code).toBeTruthy()
      const [, , batch, , , scen, ratio, thesis, risk, next] = cols!
      expect(batch).toBe('第3批')
      expect(scen, code).toBe('')
      if (NO_CORE_RATIO.has(code)) expect(ratio, code).toBe('')
      else expect(ratio, code).toMatch(/约|不成立|×|:1/)
      expect(thesis, code).not.toMatch(/^(约\s*[\d.]+|Base\/Bear)/)
      expect(risk, code).not.toMatch(/^Base\/Bear\s*约/)
      expect(next.length, code).toBeGreaterThan(8)
      expect(['观察', '等待赔率改善']).not.toContain(next)
    }
  })
})

describe('医疗第3批合并回归', () => {
  it('thesis/next 来自十列；详情含可证伪 o:；health ratio 已按锚点重写', async () => {
    const core = readFileSync(resolve('src/data/companyCore.ts'), 'utf8')
    const health = readFileSync(resolve('src/data/details/health.ts'), 'utf8')
    const srcCols = new Map(
      parseRows(core).filter(c => (BATCH3 as readonly string[]).includes(c[0])).map(c => [c[0], c]),
    )
    const { base } = await resolveMarket('us')
    // 按最新财报复核过的公司，看多理由换成复核后的，不再等于原稿十列
    const reviewed = new Map(reviewedStudies('us').map(s => [s.key, s]))
    for (const code of BATCH3) {
      const c = base.find(x => x.code === code)
      const cols = srcCols.get(code)!
      const study = reviewed.get(`us:${code}`)
      expect(c, code).toBeTruthy()
      if (study) expect(c!.thesis, code).toEqual(study.thesis)
      else {
        expect(c!.thesis.join('；')).toBe(cols[7])
        expect(c!.next.join('；')).toBe(cols[9])
      }
      // 可证伪条件：原稿写在护城河里，复核后写在「什么会推翻判断」
      if (study) expect(c!.discipline?.invalid, `${code} 推翻条件`).toMatch(/\d/)
      else expect(c!.moat?.some(m => /假设|证伪/.test(m)), `${code} o:`).toBe(true)
      const block = health.split(`@us:${code}`)[1]?.split('@us:')[0] ?? ''
      const ratio = block.match(/^ratio: 研究日价格 \$([\d.]+) 对 Base \$([\d.]+) \/ Bear \$([\d.]+).*$/m)
      expect(ratio, code).toBeTruthy()
      const [price, basePrice, bearPrice] = ratio!.slice(1).map(Number)
      if (basePrice <= price) {
        expect(ratio![0], code).toContain('基准无上行')
        expect(ratio![0], code).not.toMatch(/\d+:1/)
      } else {
        const odds = (basePrice - price) / (price - bearPrice)
        expect(ratio![0], code).toContain(`≈ ${odds.toFixed(2)}:1`)
      }
    }
  }, 60_000)
})
