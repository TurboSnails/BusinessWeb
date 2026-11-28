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

/** 对数组 JSON 的每一项删掉指定字段；不是数组时原样返回 */
export function slimJson(text, { dropItemFields }) {
  const data = JSON.parse(text)
  if (!Array.isArray(data)) return text
  const slim = data.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item
    const copy = { ...item }
    for (const field of dropItemFields) delete copy[field]
    return copy
  })
  return JSON.stringify(slim)
}

export function slimJsonPlugin(rules = SLIM_JSON_RULES) {
  return {
    name: 'businessweb-slim-json',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/')
      const rule = rules.find(r => file.endsWith(`/${r.file}`))
      return rule ? { code: slimJson(code, rule), map: null } : null
    },
  }
}
