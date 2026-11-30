// 构建 Train 策略（朋友 notes-site 的 ETF 复盘与网格实验页，原样同步在 train/notes-site），
// 输出到 dist/train，与主站同域部署。主站 vite build 会清空 dist，所以本脚本必须排在它之后。
//
// 环境变量：
//   VITE_BASE_PATH                 主站 base（GitHub Pages 为 /BusinessWeb/），Train 跟随为 <base>train
//   PUBLIC_TRAIN_SYNC_ENDPOINT     我们自己部署的 Worker 地址；不设时用下面的 OUR_SYNC_ENDPOINT（2026-11-30 部署），设为空串则只用朋友的 Worker（见 train/README.md「数据源」）
//   TRAIN_NOTES_SITE               分析报告所在站点，默认朋友主站
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const APP = resolve(ROOT, 'train/notes-site')
const OUT = resolve(ROOT, 'dist/train')
/** 我们自己部署的同步 Worker（train/notes-site/workers/grid-trading-sync，2026-11-30 部署到用户的 Cloudflare 账号）。地址不是秘密。 */
const OUR_SYNC_ENDPOINT = 'https://train-sync.grid-trading-sync.workers.dev'

const mainBase = (process.env.VITE_BASE_PATH || '/').replace(/\/?$/, '/')
const run = (cmd, args, env = {}) => {
  const result = spawnSync(cmd, args, { cwd: APP, stdio: 'inherit', env: { ...process.env, ...env } })
  if (result.status !== 0) {
    console.error(`[build-train] ${cmd} ${args.join(' ')} 失败（退出码 ${result.status}）`)
    process.exit(result.status ?? 1)
  }
}

if (!existsSync(resolve(ROOT, 'dist/index.html'))) {
  console.error('[build-train] 找不到 dist/index.html：请先运行主站 vite build')
  process.exit(1)
}
if (!existsSync(resolve(APP, 'node_modules/.bin/astro'))) {
  run('npm', ['ci', '--no-audit', '--no-fund'])
}

run(resolve(APP, 'node_modules/.bin/astro'), ['build'], {
  TRAIN_BASE: `${mainBase}train`,
  TRAIN_OUT_DIR: OUT,
  MAIN_SITE: mainBase,
  NOTES_SITE: process.env.TRAIN_NOTES_SITE || 'https://businessweb-c0u.pages.dev/',
  SITE_URL: process.env.VITE_SITE_URL || 'https://business-web-black.vercel.app',
  ASTRO_TELEMETRY_DISABLED: '1',
  PUBLIC_TRAIN_SYNC_ENDPOINT: process.env.PUBLIC_TRAIN_SYNC_ENDPOINT ?? OUR_SYNC_ENDPOINT,
})

for (const page of ['index.html', 'lab/etf-review/index.html', 'lab/grid-trading/index.html', 'lab/grid-trading/saved/index.html', 'lab/grid-trading/detail/index.html']) {
  if (!existsSync(resolve(OUT, page))) {
    console.error(`[build-train] 缺少产物 dist/train/${page}`)
    process.exit(1)
  }
}
console.log(`[build-train] 完成：dist/train（base ${mainBase}train）`)
