// L-062 取数：把两样仓库里没有的东西整理成 inputs-extra.json（入库，run.mjs 只读它与另两份已冻结的输入）。
//   ① 红利低波全收益 H20269 全史：直接用 L-053 已下载的原始响应（data-raw/lowvol-core-cn/raw/prereg/，SHA-256 与 SOURCES.md 第 7 节一致），不重新下载；
//   ② 15 个被交易全收益指数 + 000300、000922 在 2026-11-14 之后的尾段：L-018 inputs.json 止于 2026-11-25，SPEC 的窗口止于 2026-11-27，差两个交易日。
// 接口：中证指数官网公开接口，无需密钥；请求头只有通用 User-Agent，不带任何个人信息。每次请求间隔 4.5 秒。
// 纪律：本脚本只下载、清洗、记录行数 / 日期 / SHA-256，不计算任何收益、回撤。
// 用法（仓库根目录）：node docs/research/etf-timing-lowvol-2026-11-29/fetch.mjs [原始响应目录，默认 data-raw/etf-timing-lowvol/raw]
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const OUT = process.argv[2] || path.join(ROOT, 'data-raw/etf-timing-lowvol/raw')
fs.mkdirSync(OUT, { recursive: true })
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`

const TARGETS = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987', 'H00988', 'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
const TIMING = ['000300', '000922']
// 起始日选周六 2026-11-14：接口会在 tradeDate = startDate 处多补一行假行，周六便于识别并剔除。endDate 实际不含当天，20261128 返回到 2026-11-27。
const START = '20261114', END = '20261128'

// ---------- ① H20269：L-053 的冻结原始响应 ----------
const LV_FILE = 'data-raw/lowvol-core-cn/raw/prereg/perf-H20269-20041128-20261128.json'
const LV_SHA = '286a54710a1a684197c981ff0263a5a541ea101099cfc80742f16bcc0f4fef65' // data-raw/lowvol-core-cn/SOURCES.md 第 7 节
const lvBuf = fs.readFileSync(path.join(ROOT, LV_FILE))
if (sha256(lvBuf) !== LV_SHA) throw new Error('H20269 原始响应 SHA-256 与 SOURCES.md 不符')
const lowvol = []
for (const r of JSON.parse(lvBuf).data) {
  if (r.tradeDate === '20041128' || !(r.close > 0)) continue // 查询起始日假行
  lowvol.push([iso(r.tradeDate), r.close])
}
lowvol.sort((a, b) => a[0].localeCompare(b[0]))

// ---------- ② 17 个序列的尾段 ----------
const raw = {}, tail = {}
let first = true
for (const code of [...TIMING, ...TARGETS]) {
  const file = `perf-${code}-${START}-${END}.json`, p = path.join(OUT, file)
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=${START}&endDate=${END}`
  let buf = null
  if (fs.existsSync(p)) { try { const j = JSON.parse(fs.readFileSync(p)); if (Array.isArray(j.data) && j.data.length) buf = fs.readFileSync(p) } catch { /* 重新下载 */ } }
  if (!buf) {
    for (let attempt = 0; attempt < 2 && !buf; attempt++) {
      if (!first) await sleep(4500)
      first = false
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(60000) })
        const b = Buffer.from(await res.arrayBuffer())
        const j = JSON.parse(b)
        if (res.status === 200 && Array.isArray(j.data) && j.data.length) { buf = b; fs.writeFileSync(p, b) }
      } catch { /* 重试一次 */ }
      if (!buf && attempt === 0) await sleep(60000)
    }
    if (!buf) throw new Error(`${code} 尾段取数失败，停止整批（可重跑续取）`)
  }
  raw[file] = { url, sha256: sha256(buf) }
  tail[code] = JSON.parse(buf).data.filter((r) => r.tradeDate !== START && r.close > 0).map((r) => [iso(r.tradeDate), r.close]).sort((a, b) => a[0].localeCompare(b[0]))
  console.log(code, tail[code].length, tail[code][0]?.[0], tail[code].at(-1)?.[0])
}

const out = {
  note: 'L-062 补充输入：H20269 全史（取自 L-053 冻结原始响应，剔除查询起始日假行）与 17 个序列 2026-11-16 起的尾段（中证指数官网 index-perf，剔除查询起始日假行）。行：[日期, 收盘]。',
  lowvol: { code: 'H20269', rawFile: LV_FILE, rawSha256: LV_SHA, rows: lowvol },
  tail: { start: START, end: END, raw, series: tail },
}
fs.writeFileSync(path.join(HERE, 'inputs-extra.json'), JSON.stringify(out) + '\n')
console.log('H20269', lowvol.length, lowvol[0][0], lowvol.at(-1)[0], '→ inputs-extra.json')
