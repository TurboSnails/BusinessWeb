/**
 * 从 public/ 里的大 JSON 切出页面真正要读的一小块，另存成小文件（源文件不动，数据脚本照常读写完整内容）。
 * build 写入 dist；dev 中间件按请求现切。页面先请求切片，拿不到再回退到完整文件。
 *
 * us-market-data.json：74 个序列、磁盘 2.1 MB（压缩后约 229 KB），美股图表只读 series.volume（约 7 KB）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const PUBLIC_SLICES = Object.freeze([
  {
    from: 'data/us-market-data.json',
    to: 'data/us-market-volume.json',
    pick: data => ({ series: { volume: data?.series?.volume ?? null } }),
  },
])

/** 读源文件并切片；源文件缺失或不是 JSON 时返回 null（不生成切片，页面会回退到完整文件） */
export function buildSlice(slice, publicDir = path.join(ROOT, 'public')) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(publicDir, slice.from), 'utf8'))
    return JSON.stringify(slice.pick(data))
  } catch {
    return null
  }
}

export function publicSlicesPlugin({ slices = PUBLIC_SLICES, publicDir = path.join(ROOT, 'public') } = {}) {
  return {
    name: 'businessweb-public-slices',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0]
        const slice = slices.find(s => url.endsWith(`/${s.to}`))
        if (!slice) return next()
        const text = buildSlice(slice, publicDir)
        if (text === null) return next()
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(text)
      })
    },
    writeBundle(outputOptions) {
      if (!outputOptions.dir) return
      for (const slice of slices) {
        const text = buildSlice(slice, publicDir)
        if (text === null) { this.warn(`[public-slices] 跳过 ${slice.to}：读不到 ${slice.from}`); continue }
        const dest = path.join(outputOptions.dir, slice.to)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.writeFileSync(dest, text)
        this.info(`[public-slices] ${slice.to} ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`)
      }
    },
  }
}
