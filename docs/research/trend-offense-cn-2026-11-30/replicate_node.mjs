// L-088 第二实现的一部分：用影子运行同一份 strategies.mjs（timingGold、ratioTiming）在同一输入上重算规则净值，
// 输出 C1（规则 × 创业板全收益）与规则 × H00300 的逐日净值，供 replicate.py 与主实现逐日比较。
// 用法：node docs/research/trend-offense-cn-2026-11-30/replicate_node.mjs  → 同目录 replicate-node.json
import fs from 'node:fs'
import zlib from 'node:zlib'
import { ratioTiming, timingGold, windowStats } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const here = new URL('.', import.meta.url).pathname
const inp = JSON.parse(zlib.gunzipSync(fs.readFileSync(here + 'inputs.json.gz')).toString('utf8'))
const cal = new Set(inp.csi_000300.map((r) => r[0]))
const bars = (k) => inp[k].filter((r) => cal.has(r[0]) && r[0] >= '2004-12-31').map(([date, close]) => ({ date, open: close, high: close, low: close, close }))
const bull = ratioTiming(bars('csi_000300'), bars('csi_000922'))
const out = {}
for (const k of ['csi_H00300', 'cni_399606']) {
  const b = bars(k)
  const { eq, pos } = timingGold(b, bull, { fill: 'close' })
  out[k] = { dates: b.map((x) => x.date), eq, pos, l004Window: windowStats(b, eq, '2011-01-01', '2026-11-11'), w: windowStats(b, eq, '2010-12-31', '2026-11-27') }
  console.log(k, JSON.stringify(out[k].l004Window), JSON.stringify(out[k].w))
}
fs.writeFileSync(here + 'replicate-node.json', JSON.stringify(out))
