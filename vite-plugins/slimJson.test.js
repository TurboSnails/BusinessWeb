import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { SLIM_JSON_RULES, slimJson, slimJsonPlugin } from './slimJson.mjs'

describe('slimJson：打包时去掉前端不读的字段', () => {
  it('只删指定字段，其余字段与顺序不变', () => {
    const out = JSON.parse(slimJson(JSON.stringify([{ id: 'a', sources: [1], name: 'x' }, null, 3]), { dropItemFields: ['sources'] }))
    expect(out).toEqual([{ id: 'a', name: 'x' }, null, 3])
  })

  it('插件只处理登记的文件', () => {
    const plugin = slimJsonPlugin([{ file: 'src/data/x.json', dropItemFields: ['sources'] }])
    expect(plugin.transform('[{"sources":[],"id":1}]', '/repo/src/data/x.json').code).toBe('[{"id":1}]')
    expect(plugin.transform('[{"sources":[]}]', '/repo/src/data/y.json')).toBeNull()
  })

  it('未来趋势研究索引：去掉 sources 后体积降到原来的两成以下，公司页要用的来源在单独的公司 JSON 里都有', () => {
    const root = resolve(__dirname, '..')
    const raw = readFileSync(resolve(root, SLIM_JSON_RULES[0].file), 'utf8')
    const slim = slimJson(raw, SLIM_JSON_RULES[0])
    expect(slim.length).toBeLessThan(raw.length * 0.2)
    const index = JSON.parse(raw)
    for (const item of index.slice(0, 40)) {
      const company = JSON.parse(readFileSync(resolve(root, 'public/research/future-trends-2026-10-09/companies', `${item.id}.json`), 'utf8'))
      const urls = new Set(company.sources.map(s => s.url))
      for (const s of item.sources) expect(urls.has(s.url), `${item.id} ${s.url}`).toBe(true)
    }
  })
})
