// L-039 比特币日 K：冻结行（开、收、量）+ Bitstamp 原始响应里的高、低。
// 冻结行：docs/research/recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json，5,580 行 [日, 开, 收, 量]（字符串）。
// 高低价：data-raw/crypto-trend/SOURCES.md 登记的 6 个 Bitstamp 响应，一次性取回（fetch-btc-raw.mjs）并核对字节 SHA-256；
// 末两批有重叠，按 UTC 日期去重（重叠行必须相同）；开、收、量必须与冻结行数值相等（经原始响应取得时另有逐字符串相等的测试），否则拒绝使用高低价。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')

/** SOURCES.md 里 bitstamp-btcusd-* 的行：[{name, url, sha}] */
export function parseBtcSources(md) {
  const out = []
  for (const line of md.split('\n')) {
    const m = /^\| `(bitstamp-btcusd-[^`]+\.json)` \| <([^>]+)> \|.*`([0-9a-f]{64})` \|$/.exec(line)
    if (m) out.push({ name: m[1], url: m[2], sha: m[3] })
  }
  return out
}

/** 读 rawDir 下的 6 个响应，核对 SHA，返回 Map(day → {o,h,l,c,v})（字符串，按 UTC 日期去重） */
export function loadRawHL(rawDir, sources) {
  if (sources.length !== 6) throw new Error(`SOURCES.md 应有 6 个 bitstamp-btcusd 响应，实际 ${sources.length}`)
  const out = new Map()
  for (const s of sources) {
    const file = path.join(rawDir, s.name)
    const buf = fs.readFileSync(file)
    if (sha256(buf) !== s.sha) throw new Error(`${s.name}：SHA-256 与 SOURCES.md 不符，拒绝使用`)
    for (const r of JSON.parse(buf).data.ohlc) {
      const day = new Date(Number(r.timestamp) * 1000).toISOString().slice(0, 10)
      const row = { o: r.open, h: r.high, l: r.low, c: r.close, v: r.volume }
      const prev = out.get(day)
      if (prev && JSON.stringify(prev) !== JSON.stringify(row)) throw new Error(`${s.name}：${day} 与重叠批次不一致`)
      out.set(day, row)
    }
  }
  return out
}

/**
 * 冻结行 + 高低价 → [[日, 开, 高, 低, 收, 量]]（数值）。
 * @param {Array<[string,string,string,string]>} frozenRows
 * @param {Map<string,{o,h,l,c,v}>|null} hl  null → 高低为 NaN（调用方退 close 形状）
 */
export function mergeRows(frozenRows, hl) {
  let mismatch = 0
  const rows = frozenRows.map(([d, o, c, v]) => {
    const x = hl?.get(d)
    if (x && (Number(x.o) !== Number(o) || Number(x.c) !== Number(c) || Number(x.v) !== Number(v))) mismatch++
    return [d, Number(o), x ? Number(x.h) : NaN, x ? Number(x.l) : NaN, Number(c), Number(v)]
  })
  if (mismatch) throw new Error(`高低价响应与冻结行的开、收、量有 ${mismatch} 天不一致，拒绝使用高低价`)
  const missing = hl ? frozenRows.filter(([d]) => !hl.has(d)).length : null
  if (missing) throw new Error(`高低价响应缺 ${missing} 个冻结日`)
  return rows
}
