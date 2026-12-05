// 主题研究（未来趋势）精简查找索引：只有 id / key / 名称 / 代码 / 评级（约 60KB，完整索引约 750KB）。
// 瘦身规则在 vite-plugins/slimJson.mjs（虚拟模块 virtual:future-trends-lookup）；公司详情页、产业格局、公司链接只需「这家公司有没有主题研究、链接和评级」，
// 不必下载完整索引。查找规则与 futureTrendsResearch.ts 共用 futureTrendsMatch.ts。
// 只在 Vite（构建 / dev / Vitest）里用：Node 脚本的 esbuild 打包解析不了 virtual:*，不要从会被脚本打包的模块引用本文件。
import lookup from 'virtual:future-trends-lookup'
import { findResearchForCompany } from './futureTrendsMatch'

export interface ResearchLookupEntry { id: string; key: string; name: string; code: string; rating: string }

export const RESEARCH_LOOKUP = lookup as ResearchLookupEntry[]
const BY_KEY = new Map(RESEARCH_LOOKUP.map(x => [x.key, x]))

export const lookupResearchPath = (key: string): string => `/future-trends/company/${encodeURIComponent(BY_KEY.get(key)?.id ?? key)}`
export const lookupResearchForCompany = (name: string, code: string): ResearchLookupEntry | undefined =>
  findResearchForCompany(RESEARCH_LOOKUP, name, code)
