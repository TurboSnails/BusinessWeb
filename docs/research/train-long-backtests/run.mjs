import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { build } from 'esbuild'

const snapshot = await readFile(new URL('./inputs.json.gz', import.meta.url))
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./compute.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false,
  define: { 'import.meta.env.PUBLIC_TRAIN_SYNC_ENDPOINT': '""' },
})
const { compute } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
const output = compute(JSON.parse(gunzipSync(snapshot)))
const sha256 = createHash('sha256').update(snapshot).digest('hex')
// 逐年明细单独成文件，页面点开某个标的时才按需加载，列表页不必带上它
const yearly = Object.fromEntries(output.items.map(item => [item.code, item.yearly]))
const items = output.items.map(({ yearly: _yearly, ...item }) => item)
await writeFile(new URL('./results.json', import.meta.url), JSON.stringify({ ...output, items, sha256 }) + '\n')
await writeFile(new URL('./yearly.json', import.meta.url), JSON.stringify({ end: output.end, sha256, yearly }) + '\n')
console.log(`${output.items.length} 个标的，${output.windows.length} 个窗口，${output.missing.length} 个未取得行情`)
