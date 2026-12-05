// 主题研究（未来趋势）按公司名 / 代码查找的规则：完整索引（futureTrendsResearch.ts）与精简查找索引（futureTrendsLookup.ts）共用。
// 单独成文件、不引用虚拟模块：Node 构建脚本（如 scripts/build-site-index.mjs）用 esbuild 打包 futureTrendsResearch.ts 时解析不了 virtual:*。

/** 代码只比主代码：「600519 / 贵州茅台」「0700.HK（腾讯）」取斜杠、括号前的部分 */
const primaryCode = (code: string): string => code.split(/\s*[/（]\s*/)[0].trim()

export const findResearchByCode = <T extends { code: string }>(list: readonly T[], code: string): T | undefined => {
  const primary = primaryCode(code)
  return list.find(x => primaryCode(x.code) === primary)
}

/** 先按公司名精确匹配，再按主代码 */
export const findResearchForCompany = <T extends { name: string; code: string }>(list: readonly T[], name: string, code: string): T | undefined =>
  list.find(x => x.name === name) ?? findResearchByCode(list, code)
