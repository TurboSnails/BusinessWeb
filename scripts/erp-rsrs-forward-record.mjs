#!/usr/bin/env node
// L-140 前推记录：每个 A 股交易日收盘后，用中证指数官网 000300 最高 / 最低 / 收盘与 H00300 收盘算光大 RSRS，月末读 L-057 前推记录行
// 里的乐咕滚动 PE 与 10 年国债算股债性价比 z，记下目标仓位 G = max(ERP 便宜, RSRS 状态)，重算净值，写入 public/data/erp-rsrs-forward/l140.json。
// 口径与判定见 docs/research/erp-rsrs-forward-2026-12-06/SPEC.md；β 与 z 的窗口只用冻结预热快照（scripts/research/erp-rsrs-forward/warmup.json）
// 与已写入行，不重新下载历史。
// 退出码：0 正常（含「等待数据」）；1 抓取或其他错误、过了时限仍没写入、晚于时限写入、写了 erpMissing（工作流失败，由 data-freshness 巡检告警）；
//         2 已写入内容被改写（不写文件），或官网重取值 / 复算的 RSRS 与已记值不符（冻结值不改，照常追加后报错）。
// 用法：node scripts/erp-rsrs-forward-record.mjs           正常记录（2026-12-07 收盘之前什么都不写）
//       node scripts/erp-rsrs-forward-record.mjs --probe   只检查各接口可用（只打印行数与日期，不计算、不写文件）
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readJson, writeJsonIfChanged } from './lib/json-io.mjs'
import { specFor, writeDatasetFile } from './lib/dataset-specs.mjs'
import { BASE, buildRecord, frozenViolations, parseCsindexBars, parseL057 } from './lib/erp-rsrs-forward.mjs'

const OUT = fileURLToPath(new URL('../public/data/erp-rsrs-forward/l140.json', import.meta.url))
const WARMUP = fileURLToPath(new URL('./research/erp-rsrs-forward/warmup.json', import.meta.url))
const L057 = fileURLToPath(new URL('../public/data/erp-forward/l057.jsonl', import.meta.url))
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const probe = process.argv.includes('--probe')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function req(url, tries = 3) {
  let last
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', referer: 'https://www.csindex.com.cn/' }, signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (error) {
      last = error
      await sleep(3000 * (attempt + 1))
    }
  }
  throw last
}

/** 中证指数官网 index-perf：endDate 不含当天，所以传明天；startDate 那一行由解析函数丢掉 */
async function csindex(code, from, toExclusive) {
  const url = `https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${code}&startDate=${from.replaceAll('-', '')}&endDate=${toExclusive.replaceAll('-', '')}`
  return parseCsindexBars(await req(url), code, from)
}

function beijingNow(now) {
  const bj = new Date(now.getTime() + 8 * 3600_000)
  const tomorrow = new Date(bj.getTime() + 864e5)
  const back = new Date(bj.getTime() - 380 * 864e5)
  return { today: bj.toISOString().slice(0, 10), tomorrow: tomorrow.toISOString().slice(0, 10), back: back.toISOString().slice(0, 10), minutes: bj.getUTCHours() * 60 + bj.getUTCMinutes() }
}

async function main() {
  const now = new Date()
  const { today, tomorrow, back, minutes } = beijingNow(now)
  const warmup = readJson(WARMUP, null)
  if (!warmup?.bars?.length) throw new Error('预热快照缺失')
  // 取预热截止日的前几天起（与预热快照重叠，核对用），最多回看 380 天（已记行的官网核对）
  const from = back > '2026-11-20' ? back : '2026-11-20'
  const px = await csindex('000300', from, tomorrow)
  await sleep(1500)
  const hsBars = await csindex('H00300', from, tomorrow)
  const h00300 = new Map([...hsBars].map(([d, b]) => [d, b.close]))
  const calendar = [...px.keys()]
  if (!calendar.length) throw new Error('000300 一行都没取到')
  const lastBar = calendar.at(-1)
  const closedDay = lastBar < today || minutes >= 15 * 60 + 10 ? lastBar : calendar.at(-2)
  const l057Text = existsSync(L057) ? readFileSync(L057, 'utf8') : ''
  const l057 = parseL057(l057Text)

  // 与冻结预热快照重叠的日子核对一次（只报告）
  const overlap = warmup.bars.filter((b) => px.has(b[0]))
  const overlapBad = overlap.filter((b) => { const x = px.get(b[0]); return Math.abs(x.high - b[1]) > 1e-6 || Math.abs(x.low - b[2]) > 1e-6 || Math.abs(x.close - b[3]) > 1e-6 })

  if (probe) {
    const fmt = (m) => `${m.size} 行（${[...m.keys()][0]} 至 ${[...m.keys()].at(-1)}）`
    const last = px.get(closedDay)
    console.log(`探测（北京 ${today}）：000300 ${fmt(px)}，H00300 ${fmt(h00300)}；最近已收盘 ${closedDay}：最高 ${last?.high ?? '无'}、最低 ${last?.low ?? '无'}、收盘 ${last?.close ?? '无'}，H00300 ${h00300.get(closedDay) ?? '无'}；`
      + `与预热快照重叠 ${overlap.length} 天、不符 ${overlapBad.length} 天；L-057 记录 ${l057.size} 行${l057.size ? `（最新 ${[...l057.keys()].at(-1)}）` : ''}。未计算、未写入。`)
    return
  }

  const previous = readJson(OUT, null)
  const { record, added, conflicts, alarms, deferred } = buildRecord({
    previous: previous?.days ? previous : null, warmup, bars: px, h00300, l057, closedDay, nowMs: now.getTime(), generatedAt: now.toISOString(),
  })
  const broken = frozenViolations(previous?.days ? previous : null, record)
  if (broken.length) {
    console.error(`L-140 已冻结内容被改写：${broken.join('、')}，停止（未写入）`)
    process.exit(2)
  }
  // 统一外壳（scripts/lib/dataset-specs/forward.mjs 登记后）：只在顶层加字段，冻结的行原样；未登记时写纯 JSON（见 INTEGRATION.md）
  if (specFor(OUT)) writeDatasetFile(OUT, record)
  else {
    console.log('注意：dataset-specs/forward.mjs 还没有登记 erp-rsrs-forward/l140.json，本次写纯 JSON')
    writeJsonIfChanged(OUT, record, { pretty: true })
  }
  const s = record.state, sum = record.summary
  const pct = (x) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(2)}%`)
  console.log(`L-140：${record.days.length} 行（基点 ${BASE}），ERP ${record.erp.length} 个月；`
    + (added.length ? `本次写入 ${added.join('、')}；` : '本次没有新行；')
    + (deferred ? `${deferred}；` : '')
    + `截至 ${s.asOf}${s.fromWarmup ? '（预热快照）' : ''} RSRS ${s.score?.toFixed(3) ?? '—'}、状态 ${s.rsrs ? '持有' : '空仓'}，${s.erpMonth} ERP z ${s.erpZ?.toFixed(3) ?? '—'}（${s.cheap ? '便宜' : '不便宜'}），目标仓位 ${s.signal * 100}%`
    + (sum ? `；累计 E9 ${pct(sum.strategies.E9.total)}、单独 RSRS ${pct(sum.strategies.RSRS.total)}、沪深 300 ${pct(sum.strategies.HOLD.total)}` : '')
    + (overlapBad.length ? `；与预热快照重叠日不符 ${overlapBad.map((b) => b[0]).join('、')}` : ''))
  let code = 0
  if (conflicts.length) {
    console.error(`L-140 核对不符（冻结值未改）：${conflicts.join('；')}`)
    code = 2
  }
  if (alarms.length) {
    console.error(`L-140 告警：${alarms.join('；')}`)
    code = code || 1
  }
  if (code) process.exit(code)
}

await main().catch((error) => { console.error(error.message); process.exit(1) })
