#!/usr/bin/env node
// 检查 dist 里预渲染页面的站内链接，发现失效目标时退出码为 1。
// 线上（Vercel 与 GitHub Pages 的单页回退）对找不到的地址一律返回首页 HTML，失效链接从外面看不出来，所以在构建产物上查：
// - 文件类链接（有扩展名）：dist 里必须存在该文件
// - 页面类链接：必须匹配 src/App.tsx 的路由，或 dist 里有对应的 index.html（如 Train 子站）
// 用法：node scripts/check-links.mjs [--base /BusinessWeb/]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const DIST = join(ROOT, 'dist')
const baseArg = process.argv.indexOf('--base')
const BASE = (baseArg > 0 ? process.argv[baseArg + 1] : '/').replace(/\/?$/, '/')

const app = readFileSync(join(ROOT, 'src/App.tsx'), 'utf8')
const routes = [...app.matchAll(/path="([^"]+)"/g)].map(m => m[1]).filter(path => path !== '*')
const routeRes = routes.map(path => new RegExp('^' + path.replace(/\/\*$/, '(/.*)?').replace(/:[A-Za-z]+\??/g, '[^/]+').replace(/\//g, '\\/') + '/?$'))

const pages = []
const walk = dir => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      // 顶层的 assets / data / research 只有资源文件，不含预渲染页面
      if (dir === DIST && /^(assets|data|research)$/.test(name)) continue
      walk(full)
    } else if (name.endsWith('.html')) pages.push(full)
  }
}
walk(DIST)

const broken = new Map()
let links = 0
for (const file of pages) {
  const html = readFileSync(file, 'utf8')
  for (const match of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    if (match[1].startsWith('//')) continue
    let path
    try { path = decodeURIComponent(match[1]) } catch { path = match[1] }
    if (BASE !== '/') {
      if (!path.startsWith(BASE) && path !== BASE.slice(0, -1)) continue // 站外的同域地址（如 Pages 上的其他仓库）不查
      path = '/' + path.slice(BASE.length)
    }
    links++
    const isFile = /\.[a-z0-9]+$/i.test(path)
    const ok = isFile
      ? existsSync(join(DIST, path))
      : path === '/' || routeRes.some(re => re.test(path)) || existsSync(join(DIST, path, 'index.html'))
    if (!ok) {
      if (!broken.has(path)) broken.set(path, [])
      broken.get(path).push(file.slice(DIST.length))
    }
  }
}

console.log(`check-links: ${pages.length} 个页面，${links} 条站内链接，失效目标 ${broken.size} 个`)
for (const [path, from] of [...broken].sort((a, b) => b[1].length - a[1].length).slice(0, 30)) {
  console.log(`  ${path}  ← ${from.length} 处，例如 ${from[0]}`)
}
process.exit(broken.size ? 1 : 0)
