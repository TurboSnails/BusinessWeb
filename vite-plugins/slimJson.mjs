import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 打包时给大 JSON 瘦身：去掉前端不读的字段，源文件不动（数据脚本照常读写完整字段）。
 *
 * futureTrendsResearch.index.json：每条的 sources（来源列表）占约 90% 体积，且每次行情刷新都会追加一条；
 * 前端只在公司详情页显示来源，读的是单独请求的 research/future-trends-2026-10-09/companies/{id}.json（同样完整），
 * 预渲染也读那份文件。所以打进 JS 的索引里不需要 sources。
 */
export const SLIM_JSON_RULES = Object.freeze([
  { file: 'src/data/futureTrendsResearch.index.json', dropItemFields: ['sources'] },
])

/**
 * 虚拟模块：同一份源 JSON 只留部分字段，作为单独的模块导入（import x from 'virtual:…'）。
 * virtual:future-trends-lookup：按公司名 / 代码查主题研究要用的字段（约 60KB，完整索引约 750KB），
 * 给公司详情页的主题研究评级、产业格局与公司链接用（src/data/futureTrendsLookup.ts）。
 * 不用 'x.json?query' 写法：Vitest 4 的模块管线不把带自定义查询参数的 JSON 交给 JSON 插件，导入结果为空。
 */
export const SLIM_JSON_VIRTUAL = Object.freeze({
  'virtual:future-trends-lookup': { file: 'src/data/futureTrendsResearch.index.json', keepItemFields: ['id', 'key', 'name', 'code', 'rating'] },
})

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 对数组 JSON 的每一项删掉指定字段（dropItemFields）或只留指定字段（keepItemFields）；不是数组时原样返回 */
export function slimJson(text, { dropItemFields = [], keepItemFields }) {
  const data = JSON.parse(text)
  if (!Array.isArray(data)) return text
  const slim = data.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    if (keepItemFields) return Object.fromEntries(keepItemFields.filter(f => f in item).map(f => [f, item[f]]))
    const copy = { ...item }
    for (const field of dropItemFields) delete copy[field]
    return copy
  })
  return JSON.stringify(slim)
}

export function slimJsonPlugin(rules = SLIM_JSON_RULES, virtualModules = SLIM_JSON_VIRTUAL, root = ROOT) {
  return {
    name: 'businessweb-slim-json',
    enforce: 'pre',
    resolveId(id) {
      return Object.prototype.hasOwnProperty.call(virtualModules, id) ? '\0' + id : null
    },
    load(id) {
      if (!id.startsWith('\0')) return null
      const spec = virtualModules[id.slice(1)]
      if (!spec) return null
      const file = path.resolve(root, spec.file)
      this.addWatchFile?.(file)
      return `export default JSON.parse(${JSON.stringify(slimJson(fs.readFileSync(file, 'utf8'), spec))})`
    },
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/')
      const rule = rules.find(r => file.endsWith(`/${r.file}`))
      return rule ? { code: slimJson(code, rule), map: null } : null
    },
  }
}
