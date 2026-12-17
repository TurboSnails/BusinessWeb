// 只投影逐日归档的原策略和持有倍数，不将完整的日线、信号和研究回测打进首屏。
import { readFileSync, readdirSync } from 'node:fs'
const root = new URL('../data-raw/etf-timing-shadow/lowvol/', import.meta.url)
const fileName = 'data/forward-etfs.json'
export function etfArchive() {
  const rows = readdirSync(root).filter(f=>/^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().map(f=>{
    const r = JSON.parse(readFileSync(new URL(f,root),'utf8'))
    if (r.asOf+'.json'!==f || r.version!==1 || r.cost!==0.001 || !Array.isArray(r.items)) throw Error('ETF 前推快照异常 '+f)
    return [r.asOf,r.prevDate,r.items.map(i=>[i.code,i.prevDate,i.r0,i.hold])]
  })
  return JSON.stringify({version:1,rows})
}
export function forwardEtfsPlugin() {
  return {
    name:'forward-etfs',
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        if ((req.url??'').split('?')[0].replace(/^\/(?:BusinessWeb\/)?/,'')!==fileName) return next()
        res.setHeader('Content-Type','application/json; charset=utf-8')
        res.end(etfArchive())
      })
    },
    generateBundle() { this.emitFile({type:'asset',fileName,source:etfArchive()}) },
  }
}
