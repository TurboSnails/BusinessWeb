/**
 * 开发服务器：/index-panorama/ 是 public 下的独立静态页，线上（Vercel、Pages）目录地址直接给出 index.html，
 * Vite dev 的 SPA 兜底却把它当前端路由返回 404 页。这里只对该精确目录请求在内部改写到 index.html，
 * 保留 query（hash 不会发给服务器）与部署 base；浏览器地址不变，生产构建不受影响。
 */
export const INDEX_PANORAMA_DIR = '/index-panorama/'

export function rewriteIndexPanoramaUrl(url, base = '/') {
  const prefix = base.replace(/\/+$/, '')
  const at = url.search(/[?#]/)
  const pathname = at < 0 ? url : url.slice(0, at)
  const rest = at < 0 ? '' : url.slice(at)
  return pathname === prefix + INDEX_PANORAMA_DIR ? `${pathname}index.html${rest}` : null
}

export function indexPanoramaDirPlugin() {
  let base = '/'
  return {
    name: 'businessweb-index-panorama-dir',
    apply: 'serve',
    configResolved(config) { base = config.base || '/' },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD') {
          const rewritten = rewriteIndexPanoramaUrl(req.url || '', base)
          if (rewritten) req.url = rewritten
        }
        next()
      })
    },
  }
}
