// GitHub Pages 不做 SPA 改写：没有 dist/<路径>/index.html 的页面会落到 404.html，状态码是 404。
// 这里从 src/data/siteMap.ts（导航、投资分组、EXTRA_PAGES、AI 方向拼出的 SEARCHABLE_PAGES）读出所有站内页面路径，
// 让 prepare-pages 给每个页面建入口；siteMap.ts 仍是唯一来源，新增页面不用再改这里。
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/** 用 esbuild 打包 siteMap.ts 后导入，取 SEARCHABLE_PAGES 的路径（与 prerender-routes 读 seo.ts 的方式一致） */
export async function loadSiteMapPaths() {
  const bundled = await build({ entryPoints: [resolve(ROOT, 'src/data/siteMap.ts')], bundle: true, format: 'esm', write: false, logLevel: 'silent' })
  const { SEARCHABLE_PAGES } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))
  return SEARCHABLE_PAGES.map(page => page.path)
}

/**
 * 站点地图路径 → dist 下需要的目录（不带首尾斜杠）。
 * 跳过：首页（dist/index.html 已有）、外部链接、/note/ 下的 notes 站点、/index-panorama/ 与 /train/ 这类独立静态页
 * （规则同 src/data/notesLinks.ts 的 isAbsoluteUrl / isNotesPath / isStaticToolPath）；查询串与锚点去掉。
 */
export function routeDirectory(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null
  const pathname = path.replace(/[?#].*$/, '')
  if (pathname === '/note' || pathname.startsWith('/note/')) return null
  if (pathname === '/index-panorama' || pathname.startsWith('/index-panorama/')) return null
  if (pathname === '/train' || pathname.startsWith('/train/')) return null
  const directory = pathname.replace(/^\/+|\/+$/g, '')
  return directory || null
}

/** 站点地图路径与额外路由合并、去重后的目录列表 */
export function routeDirectories(paths, extra = []) {
  return [...new Set([...paths.map(routeDirectory), ...extra].filter(Boolean))]
}
