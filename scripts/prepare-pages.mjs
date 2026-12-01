import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadSiteMapPaths, routeDirectories, routeDirectory } from './lib/site-routes.mjs'

const output = resolve('dist')
// GitHub Pages does not rewrite SPA routes. Keep stable entries and a fallback.
// 站点地图与搜索索引里的内部 SPA 页面都预建入口，未知地址走 404.html。
// prerender-routes 随后会用带 SEO 正文的版本覆盖 sitemap.xml 收录的那部分。
// EXTRA_ROUTES：不在站点地图、但有固定地址的页面（旧链接与宏观大师子页；invest/top-masters 已并入宏观大师「六位精简版」，留入口让旧链接前端跳转）。
export const EXTRA_ROUTES = ['invest/ai-tools', 'invest/top-masters', 'ai/ai-skills', 'grid-trading/records', 'daily-analysis/legacy', ...['druckenmiller', 'dalio', 'marks', 'tudor-jones', 'zweig', 'grantham', 'soros', 'templeton', 'kostolany'].map(slug => `invest/macro-masters/${slug}`)]

async function optionalIndex(directory, filename) {
  try {
    return JSON.parse(await readFile(resolve(directory, 'data', filename), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function searchRouteDirectory(path) {
  const directory = routeDirectory(path)
  if (!directory) return null
  const segments = directory.split('/').map(decodeURIComponent)
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || /[\\/\0]/.test(segment))) return null
  return segments.join('/')
}

export async function pageRoutes(directory = output) {
  const [paths, site, companies] = await Promise.all([
    loadSiteMapPaths(),
    optionalIndex(directory, 'site-index.json'),
    optionalIndex(directory, 'company-index.json'),
  ])
  const sitePaths = site?.entries.filter(entry => !entry.f).map(entry => entry.u) ?? []
  const companyPaths = companies?.items.map(({ m, c }) => `/research-notes/${m}/${encodeURIComponent(c)}`) ?? []
  const searchRoutes = [...sitePaths, ...companyPaths].map(searchRouteDirectory)
  return routeDirectories(paths, [...EXTRA_ROUTES, ...searchRoutes])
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
