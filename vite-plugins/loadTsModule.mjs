/**
 * 构建期在 Node 里执行 src 下的 TS 模块：esbuild 打包成单文件 ESM 写到临时目录再 import。
 * 做法同 scripts/build-company-index.mjs；dynamic import 一并内联，import.meta.env 只给 BASE_URL。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function loadTsModule(entry, tmpPrefix = 'ts-module-') {
  const { build } = await import('esbuild')
  const res = await build({
    entryPoints: [entry],
    bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), tmpPrefix))
  const file = path.join(dir, 'bundle.mjs')
  try {
    await fs.promises.writeFile(file, res.outputFiles[0].text)
    return await import(pathToFileURL(file).href)
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true })
  }
}
