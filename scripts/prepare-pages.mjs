import { copyFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadSiteMapPaths, routeDirectories } from './lib/site-routes.mjs'

const output = resolve('dist')
// GitHub Pages does not rewrite SPA routes. Keep stable entries and a fallback.
// 站点地图（src/data/siteMap.ts）里的每个页面都预建入口，直接访问或分享链接时状态码是 200；其余深层路径走 404.html 兜底。
// prerender-routes 随后会用带 SEO 正文的版本覆盖 sitemap.xml 收录的那部分。
// EXTRA_ROUTES：不在站点地图、但有固定地址的页面（旧链接与宏观大师子页；invest/top-masters 已并入宏观大师「六位精简版」，留入口让旧链接前端跳转）。
export const EXTRA_ROUTES = ['invest/ai-tools', 'invest/top-masters', 'ai/ai-skills', 'grid-trading/records', 'daily-analysis/legacy', ...['druckenmiller', 'dalio', 'marks', 'tudor-jones', 'zweig', 'grantham', 'soros', 'templeton', 'kostolany'].map(slug => `invest/macro-masters/${slug}`)]

export async function pageRoutes() {
  return routeDirectories(await loadSiteMapPaths(), EXTRA_ROUTES)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const routes = await pageRoutes()
  for (const route of routes) {
    const directory = resolve(output, route)
    await mkdir(directory, { recursive: true })
    await copyFile(resolve(output, 'index.html'), resolve(directory, 'index.html'))
  }
  await copyFile(resolve(output, 'index.html'), resolve(output, '404.html'))
  console.log(`prepare-pages: ${routes.length} routes`)
}
