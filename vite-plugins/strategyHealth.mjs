import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { etfArchive } from './forwardEtfs.mjs'
import { loadTsModule } from './loadTsModule.mjs'

const entry='/src/features/strategy-health/deskBuild.ts'
const fileName='data/strategy-health-summary.json'
const root=new URL('../public/',import.meta.url)

export async function generateHealthSummary(mod, now=new Date()) {
  const read=path=>readFile(new URL(path, root),'utf8')
  return JSON.stringify(await mod.buildDeskHealth(read,JSON.parse(etfArchive()),now))
}

export function strategyHealthPlugin() {
  return {
    name:'strategy-health-summary',
    configureServer(server) {
      server.middlewares.use(async (req,res,next)=>{
        const path=(req.url??'').split('?')[0].replace(/^\/(?:BusinessWeb\/)?/,'')
        if (path!==fileName) return next()
        try {
          const data=await generateHealthSummary(await server.ssrLoadModule(entry))
          res.setHeader('Content-Type','application/json; charset=utf-8')
          res.setHeader('Cache-Control','no-store')
          res.end(data)
        } catch (err) { next(err) }
      })
    },
    async generateBundle() {
      const mod=await loadTsModule(fileURLToPath(new URL('..'+entry,import.meta.url)), 'strategy-health-')
      this.emitFile({type:'asset',fileName,source:await generateHealthSummary(mod)})
    },
  }
}
