// L-101 取数第 1 步：南华指数日线（南华期货官方行情站 webhq.nanhua.net 的 websocket 网关）。
//
// 南华官网旧的 JSON 接口（akshare 原 futures_*_nh）已下线；官方「南华指数」研究页的 HTTP 接口
// （mall.nanhua.net/research-api/analyst/indexTrend）只给 2012-07-17 起的数据。完整历史（2004-06-01 基日起）
// 只在官方行情站的 K 线里，走 websocket + 自有编码。这里不自己解码协议，而是在 jsdom 里加载行情站自己的
// 前端脚本，调用它导出的 getKLineData（每次 500 根日 K，向前翻页），做法参考开源项目
// hashhashgo/NanHua-DataService（src/nanhua.js）。只读公开行情，不登录、不带任何个人信息。
//
// 用法（worktree 根目录；需要能解析到 jsdom，worktree 没装依赖时把 node_modules 软链到主仓库）：
//   node docs/research/cn-cta-2026-11-30/fetch_nh.mjs <输出 raw json> [下载前端脚本的临时目录]
// 只取数，不计算任何收益。
import { createRequire } from 'module'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const require = createRequire(path.join(ROOT, 'package.json'))
const { JSDOM } = require('jsdom')

const OUT = process.argv[2]
const DIR = process.argv[3] || path.join(os.tmpdir(), 'l101-nhws')
if (!OUT) throw new Error('usage: fetch_nh.mjs <out.json> [bundle dir]')
fs.mkdirSync(DIR, { recursive: true })

const TICKERS = ['NHCI', 'NHII', 'NHAI', 'NHMI', 'NHECI']
const SITE = 'https://webhq.nanhua.net'
const UA = { 'User-Agent': 'Mozilla/5.0' }

// 1) 从首页找当前的 vendor / main 脚本名并下载到独立目录（第三方代码不放进仓库）
const html = await (await fetch(SITE + '/', { headers: UA })).text()
const scripts = [...html.matchAll(/src="(\/js\/[a-z]+\.[0-9a-f]+\.js)"/g)].map(m => m[1])
const vendor = scripts.find(s => s.includes('/vendor.'))
const main = scripts.find(s => s.includes('/main.'))
if (!vendor || !main) throw new Error('行情站脚本名没找到：' + scripts.join(','))
for (const s of [vendor, main]) {
  const f = path.join(DIR, path.basename(s))
  if (!fs.existsSync(f)) fs.writeFileSync(f, Buffer.from(await (await fetch(SITE + s, { headers: UA })).arrayBuffer()))
}

// 2) jsdom 外壳
const dom = new JSDOM('<!DOCTYPE html><p></p>', { url: SITE + '/' })
globalThis.localStorage = { _d: {}, getItem(k) { return this._d[k] ?? null }, setItem(k, v) { this._d[k] = String(v) }, removeItem(k) { delete this._d[k] }, clear() { this._d = {} } }
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.self = dom.window
globalThis.location = { href: SITE + '/', reload() {} }
const log = console.log
console.log = () => {} // 行情站脚本的调试输出很多，静音
console.warn = () => {}
await import(pathToFileURL(path.join(DIR, path.basename(vendor))).href)
await import(pathToFileURL(path.join(DIR, path.basename(main))).href)
let req
globalThis.self.webpackChunkquota_kline.push([[Math.random()], {}, r => { req = r }])
const mod = req(8382) // 行情请求模块；SD = getKLineData(symbol, count, freq, endTime)
const getKLineData = mod.SD
if (typeof getKLineData !== 'function') throw new Error('行情站脚本结构变了：找不到 getKLineData')

// 3) 逐个指数向前翻页取全部日 K
const out = { source: SITE + ' websocket 网关（行情站前端 ' + path.basename(main) + '）', fetchedAt: new Date().toISOString(), series: {} }
for (const tk of TICKERS) {
  const data = []
  let t = (await getKLineData(tk, 500, 'DAY1', null))[0]
  if (!t || !t.quotation || !t.quotation.length) throw new Error(tk + ' 无数据')
  let e = t.quotation[t.quotation.length - 1].freqTime
  data.push(...t.quotation)
  while ((t = (await getKLineData(tk, 500, 'DAY1', e))[0]) && t.quotation && t.quotation.length && e > t.quotation[t.quotation.length - 1].freqTime) {
    if (e === t.quotation[0].freqTime) data.push(...t.quotation.slice(1))
    else data.push(...t.quotation)
    e = t.quotation[t.quotation.length - 1].freqTime
  }
  // freqTime = 北京时间当日 0 点的 Unix 秒；只留日期、收盘、结算（若有）
  const rows = data.map(q => [new Date((q.freqTime + 8 * 3600) * 1000).toISOString().slice(0, 10), q.close, q.settle ?? null]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
  out.series[tk] = rows
  log(tk, rows.length, rows[0][0], rows[rows.length - 1][0])
}
fs.writeFileSync(OUT, JSON.stringify(out))
try { mod.zu() } catch { /* ignore */ }
process.exit(0)
