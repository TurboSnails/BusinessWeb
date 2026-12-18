import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { etfArchive } from './forwardEtfs.mjs'
import { loadTsModule } from './loadTsModule.mjs'

const entry='/src/features/strategy-health/deskBuild.ts'
const fileName='data/strategy-health-summary.json'
const alertsName='data/strategy-health-alerts.json'
const root=new URL('../public/',import.meta.url)

export async function generateHealthAssets(mod, now=new Date()) {
  const read=path=>readFile(new URL(path, root),'utf8')
  const {summary,alerts}=await mod.buildHealthAssets(read,JSON.parse(etfArchive()),now)
  return {[fileName]:JSON.stringify(summary),[alertsName]:JSON.stringify(alerts)}
}

export function strategyHealthPlugin() {
  return {
    name:'strategy-health-summary',
    configureServer(server) {
      server.middlewares.use(async (req,res,next)=>{
        const path=(req.url??'').split('?')[0].replace(/^\/(?:BusinessWeb\/)?/,'')
        if (path!==fileName && path!==alertsName) return next()
        try {
          const data=await generateHealthAssets(await server.ssrLoadModule(entry))
          res.setHeader('Content-Type','application/json; charset=utf-8')
          res.setHeader('Cache-Control','no-store')
          res.end(data[path])
        } catch (err) { next(err) }
      })
    },
    async generateBundle() {
      const mod=await loadTsModule(fileURLToPath(new URL('..'+entry,import.meta.url)), 'strategy-health-')
      for (const [name,source] of Object.entries(await generateHealthAssets(mod)))
        this.emitFile({type:'asset',fileName:name,source})
    },
  }
}
