import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { routePreloadPlugin } from './routePreload.mjs'

function chunk(fileName, source, imports = [], css = [], isEntry = false) {
  return { type: 'chunk', fileName, moduleIds: ['/repo/src/' + source], imports, isEntry, viteMetadata: { importedCss: new Set(css) } }
}
const bundle = {
  'app.js': chunk('app.js', 'main.tsx', ['lib.js'], ['app.css'], true),
  'lib.js': chunk('lib.js', 'lib.ts'),
  'lake.js': chunk('lake.js', 'Lake.tsx', ['lib.js'], ['lake.css']),
  'home.js': chunk('home.js', 'pages/Home.tsx', ['lake.js', 'app.js'], ['home.css']),
  'daily.js': chunk('daily.js', 'features/invest-home/HomeToday.tsx', ['app.js', 'lake.js']),
  'hub.js': chunk('hub.js', 'pages/InvestHub.tsx', ['lake.js', 'lib.js']),
  'other.js': chunk('other.js', 'pages/Other.tsx'),
}
function links(pathname, { base = '/', wide = true, saveData = false } = {}) {
  const plugin = routePreloadPlugin()
  plugin.configResolved({ base })
  const [script] = plugin.transformIndexHtml('', { bundle })
  const list = []
  runInNewContext(script.children, {
    document: { createElement: () => ({}), head: { appendChild: el => list.push(el) } },
    location: { pathname }, navigator: { connection: { saveData } }, matchMedia: () => ({ matches: wide }),
  })
  return list
}

it('只提前取当前宽屏路由及其静态依赖，排除入口和重复依赖，不提前应用样式', () => {
  const home = links('/')
  expect(home.map(x => x.href).sort()).toEqual(['/daily.js', '/home.css', '/home.js', '/lake.css', '/lake.js'])
  expect(home.filter(x => x.rel === 'preload').every(x => x.as === 'style')).toBe(true)
  expect(home.filter(x => x.rel === 'modulepreload')).toHaveLength(3)
  expect(links('/invest/').map(x => x.href).sort()).toEqual(['/hub.js', '/lake.css', '/lake.js'])
  expect(links('/invest/daily')).toEqual([])
})

it('子目录、窄屏、省流量都不误取', () => {
  const base = '/BusinessWeb/'
  expect(links('/BusinessWeb/invest', { base }).map(x => x.href)).toContain('/BusinessWeb/hub.js')
  expect(links('/BusinessWeb/', { base }).map(x => x.href)).toContain('/BusinessWeb/home.js')
  expect(links('/BusinessWeb', { base })).toEqual(links('/BusinessWeb/', { base }))
  expect(links('/invest', { base })).toEqual([])
  expect(links('/invest', { wide: false })).toEqual([])
  expect(links('/', { saveData: true })).toEqual([])
})
