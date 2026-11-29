// 研究存档的链接规则：数据刷新快照等只保留在仓库（数据脚本还要读），不随网站部署，链接指向 GitHub 上的同一文件。
// 前端、scripts/prune-dist-archive.mjs 与 scripts/prerender-routes.mjs 共用这一份（Node 直接加载本文件，不要引入无扩展名导入）。

/** public 下以这些前缀开头的目录不随网站部署（构建后从 dist 删除） */
export const ARCHIVE_PREFIXES = ['research/data-refresh-', 'research/comprehensive-valuation-', 'research/lynch-inputs-']
/** 公开仓库里 public/ 的浏览地址 */
export const ARCHIVE_BLOB_BASE = 'https://github.com/TurboSnails/BusinessWeb/blob/main/public/'

/** 去掉前导 /、./ 与 public/，得到 public 下的相对路径（例如 research/data-refresh-2026-11-29/a.json） */
export function publicPath(url: string): string {
  return url.replace(/^\.?\//, '').replace(/^public\//, '')
}

/** 是否属于不随网站部署的存档 */
export function isArchived(url: string): boolean {
  const path = publicPath(url)
  return ARCHIVE_PREFIXES.some(prefix => path.startsWith(prefix))
}

/** 站内研究文件的链接：存档指向 GitHub 上的同一文件，其余用站点前缀（GitHub Pages 为 /BusinessWeb/） */
export function researchHref(url: string, base: string): string {
  const path = publicPath(url)
  if (isArchived(path)) return ARCHIVE_BLOB_BASE + path.split('/').map(encodeURIComponent).join('/')
  return base.replace(/\/?$/, '/') + path
}
