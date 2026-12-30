/** 宽屏直达首页或投资页时，和入口并行下载本页组件。只遍历静态依赖，不展开其他懒加载页面。 */
const routes = {
  '/': ['/src/pages/Home.tsx', '/src/features/invest-home/HomeToday.tsx'],
  '/invest': ['/src/pages/InvestHub.tsx'],
}

function filesOf(chunks, bundle) {
  const files = new Set()
  function add(chunk) {
    if (chunk?.type !== 'chunk' || files.has(chunk.fileName)) return
    files.add(chunk.fileName)
    for (const file of chunk.viteMetadata?.importedCss ?? []) files.add(file)
    for (const name of chunk.imports) add(bundle[name])
  }
  chunks.forEach(add)
  return files
}

export function routePreloadPlugin() {
  let base
  return {
    name: 'businessweb-route-preload',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml(_, { bundle }) {
      if (!bundle || !base?.startsWith('/') || base.startsWith('//')) return []
      const chunks = Object.values(bundle).filter(chunk => chunk.type === 'chunk')
      const initial = filesOf(chunks.filter(chunk => chunk.isEntry), bundle)
      const paths = {}
      for (const [route, sources] of Object.entries(routes)) {
        const roots = chunks.filter(chunk => chunk.moduleIds.some(id => sources.some(src => id.endsWith(src))))
        const files = [...filesOf(roots, bundle)].filter(file => !initial.has(file))
        if (files.length) paths[base + route.slice(1)] = files.map(file => base + file)
      }
      if (!Object.keys(paths).length) return []
      // CSS 只预取，仍由 Vite 在路由加载时按原顺序应用。子目录部署也使用构建后的绝对路径。
      const json = JSON.stringify(paths).replaceAll('<', '\\u003c')
      return [{ tag: 'script', injectTo: 'head', attrs: { id: 'route-preload' }, children: `
        (function () {
          if (!matchMedia('(min-width: 900px)').matches || navigator.connection?.saveData) return
          var path = location.pathname, routes = ${json}
          var files = routes[path] || routes[path.replace(/\\/$/, '')] || routes[path + '/']
          if (!files) return
          files.forEach(function (file) {
            var link = document.createElement('link')
            var css = file.endsWith('.css')
            link.rel = css ? 'preload' : 'modulepreload'
            link.as = css ? 'style' : 'script'
            link.crossOrigin = ''
            link.href = file
            document.head.appendChild(link)
          })
        })()
      ` }]
    },
  }
}
