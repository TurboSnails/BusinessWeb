import { describe, expect, it } from 'vitest'
import { indexPanoramaDirPlugin, rewriteIndexPanoramaUrl } from './indexPanoramaDir.mjs'

describe('indexPanoramaDir：dev 下目录地址内部落到 index.html', () => {
  it('只改写精确目录请求，保留 query', () => {
    expect(rewriteIndexPanoramaUrl('/index-panorama/')).toBe('/index-panorama/index.html')
    expect(rewriteIndexPanoramaUrl('/index-panorama/?v=1&x=%E6%8C%87')).toBe('/index-panorama/index.html?v=1&x=%E6%8C%87')
    expect(rewriteIndexPanoramaUrl('/index-panorama/#/index/000300.SH')).toBe('/index-panorama/index.html#/index/000300.SH')
  })

  it('其他地址不动：已显式 index.html、子文件、无斜杠、相似前缀、前端路由', () => {
    for (const url of ['/index-panorama/index.html', '/index-panorama/app.js', '/index-panorama', '/index-panorama/x/', '/index-panorama-x/', '/invest', '/a/index-panorama/']) {
      expect(rewriteIndexPanoramaUrl(url)).toBeNull()
    }
  })

  it('Pages 前缀下同样改写，保留前缀；无前缀的请求不改写', () => {
    expect(rewriteIndexPanoramaUrl('/BusinessWeb/index-panorama/?a=1', '/BusinessWeb/')).toBe('/BusinessWeb/index-panorama/index.html?a=1')
    expect(rewriteIndexPanoramaUrl('/index-panorama/', '/BusinessWeb/')).toBeNull()
  })

  it('中间件只改 GET/HEAD 的 req.url 并继续；生产构建不启用', () => {
    const plugin = indexPanoramaDirPlugin()
    expect(plugin.apply).toBe('serve')
    plugin.configResolved({ base: '/' })
    let handler
    plugin.configureServer({ middlewares: { use: fn => { handler = fn } } })
    const run = (method, url) => {
      const req = { method, url }
      let called = 0
      handler(req, {}, () => { called++ })
      return [req.url, called]
    }
    expect(run('GET', '/index-panorama/?q=1')).toEqual(['/index-panorama/index.html?q=1', 1])
    expect(run('HEAD', '/index-panorama/')).toEqual(['/index-panorama/index.html', 1])
    expect(run('POST', '/index-panorama/')).toEqual(['/index-panorama/', 1])
    expect(run('GET', '/invest')).toEqual(['/invest', 1])
  })
})
