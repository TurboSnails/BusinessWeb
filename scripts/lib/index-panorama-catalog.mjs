// 指数全景发布包里的全量指数（代码、名称、分类），供全站索引直达 /index-panorama/#/index/<代码>。
// 解包与结构校验复用 scripts/index-panorama-sync.mjs 的 validateBundle（含重复代码、日期轴等），不另写解包，也不依赖手写名单。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUNDLE, validateBundle } from '../index-panorama-sync.mjs'

export const INDEX_PANORAMA_PATH = '/index-panorama/'
export const indexPanoramaPath = code => `${INDEX_PANORAMA_PATH}#/index/${encodeURIComponent(code)}`

export function readIndexPanorama(root) {
  const file = join(root, 'public/index-panorama', BUNDLE)
  const { data, errors } = validateBundle(readFileSync(file, 'utf8'))
  if (errors.length) throw new Error(`Invalid index panorama bundle:\n  ${errors.slice(0, 10).join('\n  ')}`)
  // 名称保留数据包里的真实名字；中证与申万的同名行业（食品饮料、有色金属）靠代码和说明区分。
  return data.indices.map(row => {
    const code = String(row.code ?? '').trim()
    const name = String(row.name ?? '').replace(/\s+/g, ' ').trim()
    if (!code || !name) throw new Error(`Invalid index panorama record: ${code} ${name}`)
    return { code, name, category: String(row.category ?? '').trim(), description: String(row.description ?? '').trim() }
  })
}
